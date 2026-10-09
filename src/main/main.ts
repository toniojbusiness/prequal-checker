import { started } from "./startup";
import { app, BrowserWindow, ipcMain, WebContentsView, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { SIDEBAR_WIDTH, type Profile, type ProfileInput, type RunState } from "../shared/types";
import { adapters, findAdapter, isAllowedUrl } from "./adapters";
import { handOffIfBlocked, requireSoftPullDisclosure } from "./adapters/guards";
import type { Adapter, AdapterContext } from "./adapters/types";
import { Cdp, DEEP } from "./cdp";
import { explore, parseSteps, type ExplorePage } from "./explore";
import { redactor, scanPage, type FillOutcome } from "./adapters/stepFiller";
import { loadProfile, rememberAnswer, saveProfile, toView, validateProfile } from "./profile";

/** The value given after `flag` on the command line, if the flag is there. */
function option(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index === -1 ? undefined : process.argv[index + 1];
}

/**
 * `--time-limit <s>` (540 by default): how long each --test-run site, or an --explore, may take.
 * The run is then stopped and reported as failed, so no run outlives its limit.
 */
const timeLimitMs = (() => {
  const value = option("--time-limit");
  if (value === undefined) return 540_000;
  const seconds = Number(value);
  if (!(seconds > 0)) throw new Error(`--time-limit takes a number of seconds, not "${value}"`);
  return seconds * 1000;
})();

// Snapshot mode must never see or overwrite the real profile.
if (process.argv.includes("--snapshot")) {
  app.setPath("userData", path.join(app.getPath("temp"), `prequal-snapshot-${process.pid}`));
}

// `--isolated` (with --test-run or --dump-site): fresh browser storage and a copy of the saved
// profile, so several test runs can go at once without sharing cookies or sessions. The copy
// is removed on quit; page shapes stay in the printed folder.
if (process.argv.includes("--isolated")) {
  const real = path.join(app.getPath("userData"), "profile.bin");
  const dir = mkdtempSync(path.join(app.getPath("temp"), "prequal-isolated-"));
  if (existsSync(real)) copyFileSync(real, path.join(dir, "profile.bin"));
  app.setPath("userData", dir);
  // On every way out, app.exit() included, which skips will-quit.
  process.on("exit", () => rmSync(path.join(dir, "profile.bin"), { force: true }));
  console.log(`ISOLATED ${dir}`);
}

// Present as the Chromium it is, without the Electron/app tokens some sites reject.
app.userAgentFallback = app.userAgentFallback.replace(/ (Electron|prequal-checker)\/\S+/g, "");

let sidebar: BrowserWindow;
let site: WebContentsView;
/** The site whose domains the panel may currently navigate within. */
let currentAdapter: Pick<Adapter, "allowedDomains"> | null = null;
let activeRun: { controller: AbortController; resume: (() => void) | null } | null = null;

function createWindow(): void {
  sidebar = new BrowserWindow({
    width: 1360,
    height: 900,
    minWidth: 1000,
    minHeight: 640,
    title: "Prequal Checker",
    backgroundColor: "#f6f7f9",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  sidebar.loadFile(path.join(__dirname, "renderer", "index.html"));

  site = new WebContentsView({
    webPreferences: {
      partition: "persist:profile-default",
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  site.setVisible(false);
  sidebar.contentView.addChildView(site);
  layout();
  sidebar.on("resize", layout);

  const contents = site.webContents;
  contents.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  const guard = (event: { preventDefault(): void }, url: string) => {
    if (!currentAdapter || !isAllowedUrl(currentAdapter, url)) {
      event.preventDefault();
      console.warn(`Blocked navigation to ${url}`);
    }
  };
  contents.on("will-navigate", guard);
  contents.on("will-redirect", guard);
}

function layout(): void {
  const [width, height] = sidebar.getContentSize() as [number, number];
  site.setBounds({ x: SIDEBAR_WIDTH, y: 0, width: width - SIDEBAR_WIDTH, height });
}

function sendStatus(siteId: string, state: RunState, message: string): void {
  if (testRun) console.log(`TEST ${siteId} ${state}: ${message}`);
  sidebar.webContents.send("run:status", { siteId, state, message });
}

const OUTCOME_STATE: Record<FillOutcome, RunState> = {
  "final-step": "ready-to-submit",
  "results-page": "results",
  "unrecognized-page": "stopped",
  submitted: "submitted",
  "existing-account": "stopped",
};

const OUTCOME_MESSAGE: Record<FillOutcome, string> = {
  "final-step": "Form filled up to the final step. Review it in the panel, and submit it yourself if it looks right.",
  "results-page": "Your results are showing in the panel. Nothing on that page was clicked.",
  "unrecognized-page": "Stopped on a page with no questions I recognise. Take a look in the panel.",
  submitted: "Sign-up sent. If the site asks for a verification code or shows an error, finish it in the panel.",
  "existing-account": "This email already has an account here, so there is nothing to create. Sign in in the panel if you want to.",
};

/** Validates up front so the caller sees setup errors; progress then streams as status events. */
async function startRun(siteId: string): Promise<void> {
  if (activeRun) throw new Error("A site is already running");
  const adapter = findAdapter(siteId);
  const stored = await loadProfile();
  if (!stored) throw new Error("Save your profile before running a site");
  let profile: Profile;
  try {
    profile = validateProfile(stored);
  } catch (err) {
    const problems = err instanceof Error ? err.message.replace(/^Profile not saved: /, "") : String(err);
    throw new Error(`Your profile needs updating before this run (click Edit): ${problems}`);
  }
  void runSite(adapter, profile);
}

/**
 * In `--test-run` mode a hand-off ends the run instead of waiting, so problems are
 * reported rather than left for a person; status lines also go to stdout.
 */
const testRun = process.argv.includes("--test-run");

/**
 * Starts the time limit (--time-limit) on a run: once it passes, `controller` is aborted and the
 * page's loading stopped. A run that still hasn't ended 15 s later (a page script that never
 * returns) ends the app with exit code 1. Call `stop` when the run ends.
 */
function startTimeLimit(controller: AbortController): { stop(): void; passed(): boolean } {
  let passed = false;
  let backstop: NodeJS.Timeout | undefined;
  const timer = setTimeout(() => {
    passed = true;
    controller.abort(new DOMException(`Stopped at the ${timeLimitMs / 1000} s time limit (--time-limit)`, "AbortError"));
    site.webContents.stop();
    backstop = setTimeout(() => {
      console.error(`The run didn't stop at its ${timeLimitMs / 1000} s time limit; quitting`);
      app.exit(1);
    }, 15_000);
  }, timeLimitMs);
  return {
    stop: () => {
      clearTimeout(timer);
      clearTimeout(backstop);
    },
    passed: () => passed,
  };
}

/** Page-side: labels of fields the site flags as invalid, and its visible error messages. No values. */
const SITE_COMPLAINTS = `(() => {
  ${DEEP}
  const shown = el => el.getClientRects().length > 0;
  const textOf = el => (el.innerText || "").trim().replace(/\\s+/g, " ");
  const labelOf = el => (el.id && el.getRootNode().querySelector('label[for="' + CSS.escape(el.id) + '"]')?.innerText) || el.getAttribute("aria-label") || el.name || el.id || "";
  const invalid = deepAll('[aria-invalid="true"]').filter(shown).map(el => labelOf(el).trim());
  const errors = deepAll('[role=alert], [aria-live], [class*="error" i], [class*="invalid" i], [class*="helper" i]')
    .filter(el => shown(el) && !el.querySelector("input, select, textarea") && textOf(el).length > 3 && textOf(el).length < 200)
    .map(textOf);
  return { invalid: [...new Set(invalid)], errors: [...new Set(errors)].slice(0, 12) };
})()`;

async function runSite(adapter: Adapter, profile: Profile): Promise<void> {
  const siteId = adapter.id;
  const run: NonNullable<typeof activeRun> = { controller: new AbortController(), resume: null };
  const { signal } = run.controller;
  const limit = testRun ? startTimeLimit(run.controller) : null;
  activeRun = run;
  currentAdapter = adapter;
  site.setVisible(true);
  const cdp = new Cdp(site.webContents, signal, (url) => isAllowedUrl(adapter, url));
  const status = (state: RunState, message: string) => sendStatus(siteId, state, message);
  const shapesDir = path.join(app.getPath("userData"), "page-shapes", siteId, new Date().toISOString().replace(/[:.]/g, "-"));
  const ctx: AdapterContext = {
    cdp,
    profile,
    // A test run stops on a sign-up's create button rather than making the account.
    allowSubmit: adapter.kind === "signup" && !testRun,
    saveAnswer: async (question, answer) => {
      await rememberAnswer(question, answer);
      status("running", `Saved your answer to "${question}" to your profile`);
    },
    captchaAtSubmit: !!adapter.captchaAtSubmit,
    log: (message) => status("running", message),
    handOff: async (reason) => {
      status("needs-user", reason);
      if (testRun) throw new Error(`Needs you: ${reason}`);
      await new Promise<void>((resolve, reject) => {
        run.resume = resolve;
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
      run.resume = null;
      status("running", "Continuing");
    },
    // Written at once: a test run that stops right after recording quits before an async write lands.
    recordPage: (shape) => {
      try {
        mkdirSync(shapesDir, { recursive: true });
        writeFileSync(path.join(shapesDir, `page-${shape.page}-${Date.now()}.json`), JSON.stringify(shape, null, 2));
      } catch (err) {
        console.error("Could not record page shape", err);
      }
    },
  };

  try {
    cdp.attach();
    status("running", `Opening ${adapter.name}`);
    await cdp.goto(adapter.startUrl);
    await handOffIfBlocked(ctx);
    await requireSoftPullDisclosure(cdp, adapter);
    const outcome = await adapter.fill(ctx);
    // A sign-up reaches its final step only in a test run, which stops on the create button.
    const message = adapter.kind === "signup" && outcome === "final-step"
      ? "Sign-up form filled; this test run stopped on the create button. A real run creates the account."
      : OUTCOME_MESSAGE[outcome];
    status(OUTCOME_STATE[outcome], message);
  } catch (err) {
    if (limit?.passed()) status("failed", (signal.reason as Error).message);
    else if (signal.aborted) status("cancelled", "Stopped");
    else status("failed", err instanceof Error ? err.message : String(err));
  } finally {
    if (testRun) {
      const complaints = await cdp.evaluate(SITE_COMPLAINTS).catch((err) => `unavailable (${err})`);
      console.log(`TEST ${siteId} SITE SAYS ${JSON.stringify(complaints)}`);
    }
    cdp.detach();
    limit?.stop();
    activeRun = null;
  }
}

/** Only the sidebar's own page may call the privileged IPC handlers. */
function fromSidebar(event: IpcMainInvokeEvent | IpcMainEvent): void {
  if (event.sender !== sidebar.webContents) throw new Error("IPC from untrusted sender");
}

function registerIpc(): void {
  ipcMain.handle("profile:get", async (event) => {
    fromSidebar(event);
    const profile = await loadProfile();
    return profile && toView(profile);
  });
  ipcMain.handle("profile:save", async (event, input: ProfileInput) => {
    fromSidebar(event);
    return toView(await saveProfile(input));
  });
  ipcMain.handle("sites:list", (event) => {
    fromSidebar(event);
    return adapters.map(({ id, name, kind }) => ({ id, name, kind: kind ?? "prequal" }));
  });
  ipcMain.handle("sites:run", async (event, siteId: string) => {
    fromSidebar(event);
    await startRun(siteId);
  });
  ipcMain.on("run:resume", (event) => {
    fromSidebar(event);
    activeRun?.resume?.();
  });
  ipcMain.on("run:cancel", (event) => {
    fromSidebar(event);
    if (!activeRun) return;
    activeRun.controller.abort(new Error("Cancelled"));
    site.webContents.stop();
  });
}

/**
 * `--dump-site <id>`: loads the site's start page and writes its visible form
 * controls and a screenshot to userData/dumps, for writing the adapter.
 */
async function dumpSite(siteId: string): Promise<void> {
  const adapter = findAdapter(siteId);
  currentAdapter = adapter;
  site.setVisible(true);
  const cdp = new Cdp(site.webContents, new AbortController().signal, (url) => isAllowedUrl(adapter, url));
  cdp.attach();
  await cdp.goto(adapter.startUrl);
  await cdp.sleep(5000);
  const dir = path.join(app.getPath("userData"), "dumps");
  await mkdir(dir, { recursive: true });
  const base = path.join(dir, `${siteId}-${Date.now()}`);
  const { fields, buttons, url } = await scanPage(cdp);
  await writeFile(`${base}.json`, JSON.stringify({ url, fields, buttons }, null, 2));
  await writeFile(`${base}.png`, await cdp.screenshot());
  console.log(`DUMP ${base}.json`);
  console.log(`DUMP ${base}.png`);
  cdp.detach();
}

/** An address's registrable domain, near enough: "example.com" for www.example.com, "example.co.uk" for shop.example.co.uk. */
function domainOf(url: string): string {
  const labels = new URL(url).hostname.split(".");
  const countryCode = labels.length > 2 && labels.at(-1)!.length === 2 && /^(co|com|net|org|gov|ac|edu)$/.test(labels.at(-2)!);
  return labels.slice(countryCode ? -3 : -2).join(".");
}

/**
 * `--explore <id or url> [--steps <steps>] [--domains <a,b>] [--out <file>]`: for writing a site
 * file without a scratch adapter. Opens a site's start page (or the address), takes each step
 * (see parseSteps: click a link or button by its text, go to an address, or go on inside a frame),
 * and writes a dump of every page's fields, buttons, links and frames: labels redacted, no values. It never types into
 * or fills a field. The panel stays within the site's allowedDomains, or for an address its
 * domain, unless --domains names others. A bot check that stays ends it early (see explore).
 * Returns whether it got through every step.
 */
async function exploreSite(target: string): Promise<boolean> {
  const byUrl = /^[a-z]+:\/\//i.test(target);
  if (byUrl && !target.startsWith("https://")) throw new Error(`--explore takes a site id or an https:// address, not "${target}"`);
  const adapter = byUrl ? null : findAdapter(target);
  const startUrl = adapter?.startUrl ?? target;
  const allowedDomains = option("--domains")?.split(",").filter(Boolean) ?? adapter?.allowedDomains ?? [domainOf(startUrl)];
  const steps = parseSteps(option("--steps") ?? "");
  // Labels and page text can repeat what the site remembers (a returning visitor's email).
  const profile = await loadProfile().catch(() => null);
  const redactProfile = profile ? redactor(profile) : (s: string) => s;
  const redact = (s: string) => redactProfile(s).replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "<email>");

  currentAdapter = { allowedDomains };
  site.setVisible(true);
  const controller = new AbortController();
  const limit = startTimeLimit(controller);
  const cdp = new Cdp(site.webContents, controller.signal, (url) => isAllowedUrl({ allowedDomains }, url));
  const pages: ExplorePage[] = [];
  let failure: string | undefined;
  let stopped: string | undefined;
  cdp.attach();
  try {
    stopped = await explore(cdp, startUrl, steps, {
      redact,
      allowed: (url) => isAllowedUrl({ allowedDomains }, url),
      log: (line) => console.log(`EXPLORE ${redact(line)}`),
      onPage: (page) => {
        pages.push(page);
        console.log(`EXPLORE ${pages.length} ${page.step}: ${page.url} - ${page.fields.length} fields, ${page.buttons.length} buttons, ${page.links.length} links, ${page.frames.length} frames${page.blocker ? `, ${page.blocker}` : ""}${page.error ? ` (failed: ${page.error})` : ""}`);
      },
    });
    if (stopped) console.log(`EXPLORE stopped: ${stopped}`);
  } catch (err) {
    failure = limit.passed() ? (controller.signal.reason as Error).message : err instanceof Error ? err.message : String(err);
    console.log(`EXPLORE failed: ${redact(failure)}`);
  } finally {
    cdp.detach();
    limit.stop();
  }
  const name = adapter?.id ?? new URL(startUrl).hostname;
  const out = option("--out") ?? path.join(app.getPath("userData"), "explore", `${name}-${Date.now()}.json`);
  await mkdir(path.dirname(out), { recursive: true });
  const dump = { target, site: adapter && { id: adapter.id, kind: adapter.kind ?? "prequal" }, startUrl, allowedDomains, steps: steps.map((s) => s.spec), failure: failure && redact(failure), stopped, pages };
  await writeFile(out, JSON.stringify(dump, null, 2));
  console.log(`EXPLORE DUMP ${out}`);
  return !failure && !stopped && pages.every((p) => !p.error);
}

/**
 * `--snapshot <dir>`: screenshots the sidebar in its main states, for UI review.
 * Captures only the app's own page; the site panel is a separate view.
 */
async function snapshotUi(dir: string): Promise<void> {
  const ui = sidebar.webContents;
  await new Promise<void>((resolve) => ui.once("did-finish-load", () => resolve()));
  await mkdir(dir, { recursive: true });
  const shot = async (name: string) => {
    await new Promise((resolve) => setTimeout(resolve, 400));
    await writeFile(path.join(dir, `${name}.png`), (await ui.capturePage()).toPNG());
  };
  await shot("1-initial");
  await ui.executeJavaScript(`document.getElementById("profile-edit").click()`);
  await shot("2-profile-form");
  await ui.executeJavaScript(`document.querySelector("[name=phone]").scrollIntoView({ block: "start" })`);
  await shot("2-profile-form-phone");
  await ui.executeJavaScript(`document.querySelector("[name=occupation]").scrollIntoView({ block: "start" })`);
  await shot("2a-profile-form-work");
  await ui.executeJavaScript(`document.querySelector("[name=jobCategory]").scrollIntoView({ block: "start" })`);
  await shot("2a2-profile-form-more");
  await ui.executeJavaScript(`document.querySelector("[name=loanPurpose]").scrollIntoView({ block: "start" })`);
  await shot("2a3-profile-form-more-2");
  await ui.executeJavaScript(`document.querySelector(".sidebar").scrollTop = 1e6`);
  await shot("2b-profile-form-bottom");
  await ui.executeJavaScript(`document.querySelector("[name=bankAccounts][value=checking]").click(); document.querySelector("[name=preferredLanguage][value=english]").click()`);
  await shot("2c-profile-form-selected");
  await ui.executeJavaScript(`document.querySelector(".profile-form button[type=submit]").click()`);
  await shot("3-profile-error");
  await ui.executeJavaScript(`document.querySelector(".profile-form .secondary").click()`);
  sendStatus("capital-one", "running", "Opening Capital One");
  sendStatus("capital-one", "running", "Page 1: 0 fields filled");
  sendStatus("capital-one", "needs-user", "Please fill: Mother's maiden name. Then click Continue in the sidebar.");
  await shot("4-needs-user");
  sendStatus("capital-one", "ready-to-submit", "Form filled. Review it in the panel, and submit it yourself if it looks right.");
  await shot("5-ready");
  await ui.executeJavaScript(`document.getElementById("tab-signup").click()`);
  await shot("6-signups");
  console.log(`SNAPSHOTS ${dir}`);
}

app.whenReady().then(async () => {
  registerIpc();
  createWindow();
  const snapshotIndex = process.argv.indexOf("--snapshot");
  if (snapshotIndex !== -1) {
    await snapshotUi(process.argv[snapshotIndex + 1] ?? path.join(app.getPath("temp"), "prequal-snapshots"));
    app.quit();
    return;
  }
  if (testRun) {
    // `--test-run <site>[,<site>...]`: runs each site with the saved profile, never submitting.
    const ids = (process.argv[process.argv.indexOf("--test-run") + 1] ?? "").split(",").filter(Boolean);
    await new Promise<void>((resolve) => sidebar.webContents.once("did-finish-load", () => resolve()));
    for (const id of ids.length ? ids : adapters.map((a) => a.id)) {
      try {
        const stored = await loadProfile();
        if (!stored) throw new Error("no saved profile");
        await runSite(findAdapter(id), validateProfile(stored));
      } catch (err) {
        console.log(`TEST ${id} failed: ${err instanceof Error ? err.message : err}`);
      }
    }
    app.quit();
    return;
  }
  if (process.argv.includes("--list-sites")) {
    // For scripts/test-sites.mjs: every site, and what a test run of it does outside the app.
    console.log(`SITES ${JSON.stringify(adapters.map(({ id, name, kind, testRunSideEffect }) => ({ id, name, kind: kind ?? "prequal", testRunSideEffect })))}`);
    app.quit();
    return;
  }
  if (process.argv.includes("--explore")) {
    if (await exploreSite(option("--explore") ?? "")) app.quit();
    else app.exit(1);
    return;
  }
  const dumpIndex = process.argv.indexOf("--dump-site");
  if (dumpIndex !== -1) {
    try {
      await dumpSite(process.argv[dumpIndex + 1] ?? "");
    } catch (err) {
      console.error(err);
    }
    app.quit();
    return;
  }
  started();
});

app.on("window-all-closed", () => app.quit());
