import { started } from "./startup";
import { app, BrowserWindow, ipcMain, Menu, nativeTheme, WebContentsView, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { SIDEBAR_WIDTH, type Profile, type ProfileInput, type RunState, type RunStatus, type SiteInfo, type SiteRecord, type YoloPlan, type YoloRun, type YoloSite, type YoloState, yoloLeft } from "../shared/types";
import { adapters, findAdapter, isAllowedUrl } from "./adapters";
import { followEmailedLink, LINK_OPENED } from "./adapters/emailed";
import { handOffIfBlocked, parkedReason, requireSoftPullDisclosure } from "./adapters/guards";
import type { Adapter, AdapterContext } from "./adapters/types";
import { Cdp, DEEP } from "./cdp";
import { explore, parseSteps, type ExplorePage } from "./explore";
import { redactor, scanPage, type FillOutcome } from "./adapters/stepFiller";
import { gmailReader, gmailStatus, registerGmailIpc } from "./gmail/gmail";
import { isDone, SiteLedger } from "./ledger";
import { loadProfile, rememberAnswer, saveProfile, toView, validateProfile } from "./profile";
import { followTheme, isTheme, loadTheme, saveTheme, windowBackground } from "./theme";
import { rememberBounds, savedBounds } from "./window";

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

/**
 * In `--test-run` mode a hand-off ends the run instead of waiting, so problems are
 * reported rather than left for a person; status lines also go to stdout.
 */
const testRun = process.argv.includes("--test-run");

/**
 * `--test-yolo <site>[,<site>...] [--shots <dir>] [--stop-after <n>]`: a YOLO run of just these
 * sites, all of one kind, clicked through the sidebar as a user would (see testYoloUi). Every
 * run in it is a test run: a sign-up stops on its create button, so no account is made.
 */
const testYoloIds = option("--test-yolo")?.split(",").filter(Boolean);

/**
 * `--test-mode`: the app as usual, but every run in it, single or YOLO, is a test run, so
 * nothing is submitted or created. For trying the app, and its hand-offs, safely.
 */
const testMode = process.argv.includes("--test-mode");

/** Runs that never submit or create anything, and print their status lines. */
const trial = testRun || testYoloIds !== undefined || testMode;

/** Each site's last outcome; test runs keep theirs apart. */
const ledger = new SiteLedger(trial);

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
let activeRun: { controller: AbortController; resume: (() => void) | null; status: RunStatus | null } | null = null;
/** The YOLO run going on, if any. */
let yolo: YoloRun | null = null;
/** Ends once that YOLO run has. */
let yoloDone: Promise<void> | null = null;

function createWindow(): void {
  const saved = savedBounds();
  sidebar = new BrowserWindow({
    width: 1360,
    height: 900,
    minWidth: 1000,
    minHeight: 640,
    title: "Prequal Checker",
    backgroundColor: windowBackground(),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  // Set once made: given in the options, macOS opened it elsewhere (x 140 came back as 221).
  if (saved) sidebar.setBounds(saved.bounds);
  if (saved?.maximized) sidebar.maximize();
  rememberBounds(sidebar);
  followTheme(sidebar);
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
  if (trial) console.log(`TEST ${siteId} ${state}: ${message}`);
  const status: RunStatus = { siteId, state, message };
  // Kept for a sidebar that loads again mid-run (run:current).
  if (activeRun) activeRun.status = status;
  sidebar.webContents.send("run:status", status);
}

/**
 * The app's menu, in place of Electron's default: the usual app, Edit (for copy and paste into
 * the panel's forms) and Window menus, and View without Reload, as a reload drops the sidebar's
 * Activity log.
 */
function setMenu(): void {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === "darwin" ? [{ role: "appMenu" as const }] : [{ role: "fileMenu" as const }]),
    { role: "editMenu" },
    { label: "View", submenu: [{ role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { type: "separator" }, { role: "togglefullscreen" }] },
    { role: "windowMenu" },
  ]));
}

const OUTCOME_STATE: Record<FillOutcome, RunState> = {
  "final-step": "ready-to-submit",
  "results-page": "results",
  "unrecognized-page": "stopped",
  submitted: "submitted",
  "existing-account": "stopped",
};

/** A form outcome's message in the panel, for a run the user can see there. */
const OUTCOME_MESSAGE: Record<FillOutcome, string> = {
  "final-step": "Form filled up to the final step. Review it in the panel, and submit it yourself if it looks right.",
  "results-page": "Your results are showing in the panel. Nothing on that page was clicked.",
  "unrecognized-page": "Stopped on a page with no questions I recognise. Take a look in the panel.",
  submitted: "Sign-up sent. If the site asks for a verification code or shows an error, finish it in the panel.",
  "existing-account": "This email already has an account here, so there is nothing to create. Sign in in the panel if you want to.",
};

/**
 * The same, for a YOLO run's summary: the next site has replaced the panel by the time it is read.
 * A prequalification's final step is the user's, so it isn't here (see yoloOutcome).
 */
const YOLO_MESSAGE: Record<Exclude<FillOutcome, "final-step">, string> = {
  "results-page": "Your results were shown in the panel. Run it again to see them.",
  "unrecognized-page": "Stopped on a page with no questions I recognise. Run it again to look at it in the panel.",
  submitted: "Sign-up sent.",
  "existing-account": "This email already has an account here, so there is nothing to create.",
};

/** The saved profile, checked for a run. */
async function profileForRun(): Promise<Profile> {
  const stored = await loadProfile();
  if (!stored) throw new Error("Save your profile before running a site");
  try {
    return validateProfile(stored);
  } catch (err) {
    const problems = err instanceof Error ? err.message.replace(/^Profile not saved: /, "") : String(err);
    throw new Error(`Your profile needs updating before this run (click Edit): ${problems}`);
  }
}

function yoloGoing(): boolean {
  return !!yolo && !yolo.endedAt;
}

/** Validates up front so the caller sees setup errors; progress then streams as status events. */
async function startRun(siteId: string): Promise<void> {
  if (activeRun || yoloGoing()) throw new Error("A site is already running");
  const adapter = findAdapter(siteId);
  void runSite(adapter, await profileForRun());
}

/**
 * Starts the time limit (--time-limit) on a run: once it passes, `controller` is aborted and the
 * page's loading stopped. A run that still hasn't ended 15 s later (a page script that never
 * returns) ends the app with exit code 1, unless `quitIfStuck` is false. Call `stop` when the
 * run ends.
 */
function startTimeLimit(controller: AbortController, quitIfStuck = true): { stop(): void; passed(): boolean } {
  let passed = false;
  let backstop: NodeJS.Timeout | undefined;
  const timer = setTimeout(() => {
    passed = true;
    controller.abort(new DOMException(`Stopped at the ${timeLimitMs / 1000} s time limit (--time-limit)`, "AbortError"));
    site.webContents.stop();
    if (quitIfStuck) backstop = setTimeout(() => {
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

/** How a run ended: its last status, and the form's outcome if it got that far. */
interface RunResult {
  state: RunState;
  message: string;
  outcome?: FillOutcome;
  /**
   * A sent sign-up's emailed code or link (SignupAdapter.emailed): "link opened" for a link
   * opened from Gmail; "link unread", or "code unread" with Gmail not connected to read the
   * code, leave the account maybe unfinished.
   */
  emailed?: "link opened" | "link unread" | "code unread";
}

/** A parked run's hand-off: the run ends there rather than waiting for the user. */
class Parked extends Error {}

/**
 * Runs one site, and saves how it ended to the ledger. With `park` (a YOLO run), a hand-off ends
 * the run as "parked" instead of waiting for the user, and the run stops at its time limit, so
 * neither holds up the queue. Returns where the run leaves the site in a YOLO run, and why.
 */
async function runSite(adapter: Adapter, profile: Profile, park = false): Promise<[YoloState, string]> {
  const siteId = adapter.id;
  const startedAt = new Date().toISOString();
  const run: NonNullable<typeof activeRun> = { controller: new AbortController(), resume: null, status: null };
  const { signal } = run.controller;
  const limit = trial || park ? startTimeLimit(run.controller, trial) : null;
  activeRun = run;
  currentAdapter = adapter;
  site.setVisible(true);
  const cdp = new Cdp(site.webContents, signal, (url) => isAllowedUrl(adapter, url));
  let result: RunResult = { state: "failed", message: "The run ended without a status" };
  const status = (state: RunState, message: string) => {
    result = { state, message };
    sendStatus(siteId, state, message);
  };
  const shapesDir = path.join(app.getPath("userData"), "page-shapes", siteId, new Date().toISOString().replace(/[:.]/g, "-"));
  const ctx: AdapterContext = {
    cdp,
    profile,
    // A test run stops on a sign-up's create button rather than making the account.
    allowSubmit: adapter.kind === "signup" && !trial,
    saveAnswer: async (question, answer) => {
      await rememberAnswer(question, answer);
      status("running", `Saved your answer to "${question}" to your profile`);
    },
    captchaAtSubmit: !!adapter.captchaAtSubmit,
    log: (message) => status("running", message),
    // Never in a test run or test YOLO run: a code typed there would create the account.
    email: adapter.kind === "signup" && !trial ? gmailReader(adapter, { signal, startedAt: Date.now(), log: (message) => status("running", message) }) : undefined,
    handOff: async (reason) => {
      // A run stopped meanwhile would never resume.
      signal.throwIfAborted();
      // Aborting too ends the run even where a site's own code catches the error.
      if (park) {
        run.controller.abort(new Parked(parkedReason(reason)));
        throw signal.reason;
      }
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
    signal.throwIfAborted();
    // A site that emails a link to finish the account gets it opened from Gmail.
    const linked = outcome === "submitted" ? await followEmailedLink(ctx) : null;
    // A sign-up reaches its final step only in a test run, which stops on the create button.
    const message = adapter.kind === "signup" && outcome === "final-step"
      ? "Sign-up form filled; this test run stopped on the create button. A real run creates the account."
      : linked ?? OUTCOME_MESSAGE[outcome];
    status(OUTCOME_STATE[outcome], message);
    result.outcome = outcome;
    if (outcome === "submitted" && adapter.kind === "signup" && adapter.emailed && !trial) {
      // A link not opened, or a code Gmail couldn't read, leaves the account for the user to finish.
      if ("link" in adapter.emailed) result.emailed = linked === LINK_OPENED ? "link opened" : "link unread";
      else if (!(await gmailStatus().catch(() => null))?.connected) result.emailed = "code unread";
    }
  } catch (err) {
    if (signal.reason instanceof Parked) status("parked", signal.reason.message);
    else if (limit?.passed()) status("failed", (signal.reason as Error).message);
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
  return recordOutcome(adapter, profile, result, park, startedAt);
}

/** A run's message as it is saved: profile values and email addresses redacted. */
function redactReason(profile: Profile, message: string): string {
  return redactor(profile)(message.trim()).replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "<email>");
}

/**
 * Saves how a run left its site to the ledger, and shows it in the sidebar. A run the user
 * watched also updates the site's entry in its section's last YOLO run, so a site run from the
 * Needs you list leaves it once it's finished.
 */
function recordOutcome(adapter: Adapter, profile: Profile, result: RunResult, park: boolean, startedAt: string): [YoloState, string] {
  const attended = !park && !testRun;
  const [state, message] = yoloOutcome(adapter, result, attended);
  const reason = redactReason(profile, message);
  const at = new Date().toISOString();
  // A sign-up sent but maybe not finished (its emailed code or link unread) isn't counted yet.
  const account = result.outcome === "existing-account" ? "existing" : result.outcome === "submitted" && adapter.kind === "signup" && state === "done" ? "created" : undefined;
  const record: SiteRecord = { state: park && state === "needs-user" ? "parked" : result.state, done: state === "done", reason, at, ...(account ? { account } : {}) };
  sidebar.webContents.send("ledger:update", adapter.id, ledger.record(profile.email, adapter.id, record));
  // A run stopped part way leaves the site as it was.
  if (attended && result.state !== "cancelled") settleYoloEntry(adapter, { state, reason, startedAt, endedAt: at });
  return [state, reason];
}

/** Sets a site's entry in its section's last YOLO run, which has ended, to how a later run left it. */
function settleYoloEntry(adapter: Adapter, update: Omit<YoloSite, "id" | "name">): void {
  const run = lastYoloRuns()[adapter.kind ?? "prequal"];
  const entry = run?.test === trial ? run.sites.find((s) => s.id === adapter.id) : undefined;
  if (!run || !entry) return;
  Object.assign(entry, update);
  publishYolo(run);
}

// YOLO runs

function isKind(kind: unknown): kind is SiteInfo["kind"] {
  return kind === "prequal" || kind === "signup";
}

/** A section's sites in list order: those a YOLO run of it takes. */
function yoloSites(kind: SiteInfo["kind"]): Adapter[] {
  return adapters.filter((a) => (a.kind ?? "prequal") === kind && (!testYoloIds || testYoloIds.includes(a.id)));
}

function yoloFile(run: YoloRun): string {
  return path.join(app.getPath("userData"), "yolo-runs", `${run.startedAt.replace(/[:.]/g, "-")}-${run.kind}.json`);
}

/** Saves the run, so its summary survives closing the app, and shows it in the sidebar. */
function publishYolo(run: YoloRun): void {
  try {
    mkdirSync(path.dirname(yoloFile(run)), { recursive: true });
    writeFileSync(yoloFile(run), JSON.stringify(run, null, 2));
  } catch (err) {
    console.error("Could not save the YOLO run's summary", err);
  }
  sidebar.webContents.send("yolo:status", run);
}

/** The latest YOLO run of each section: the one going on, or the last saved. */
function lastYoloRuns(): Partial<Record<SiteInfo["kind"], YoloRun>> {
  const dir = path.join(app.getPath("userData"), "yolo-runs");
  const latest: Partial<Record<SiteInfo["kind"], YoloRun>> = {};
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")).sort() : [];
  for (const file of files) {
    try {
      const run = JSON.parse(readFileSync(path.join(dir, file), "utf8")) as YoloRun;
      if (isKind(run.kind) && Array.isArray(run.sites)) latest[run.kind] = run;
    } catch (err) {
      console.error(`Could not read the YOLO summary ${file}`, err);
    }
  }
  for (const run of Object.values(latest)) {
    // A saved run that never ended was cut short by the app closing.
    if (run === yolo || run.endedAt) continue;
    run.interrupted = true;
    for (const entry of run.sites) {
      if (entry.state !== "running") continue;
      entry.state = "stopped";
      entry.reason = "The app closed during this site's run.";
    }
  }
  if (yolo) latest[yolo.kind] = yolo;
  return latest;
}

/**
 * Where a site's run leaves it in a YOLO run, and why, worded for a summary read after the panel
 * has moved on to the next site. `attended`: a run the user watched, not one parked in a YOLO
 * run, so a prequalification's final step is in front of them in the panel.
 */
function yoloOutcome(adapter: Adapter, { state, message, outcome, emailed }: RunResult, attended = false): [YoloState, string] {
  switch (state) {
    case "submitted":
      if (emailed === "link unread") return ["needs-user", message.replace(/^Sign-up sent\. /, "Sign-up sent, but it may not be finished. ")];
      if (emailed === "code unread") {
        return ["needs-user", "Sign-up sent, but this site emails a code to finish the account and Gmail isn't connected to read it, so it may not be finished. Check your email, and sign in on the site to finish it."];
      }
      return ["done", emailed === "link opened" ? "Sign-up sent, and the link it emailed you was opened." : YOLO_MESSAGE.submitted];
    case "results":
      return ["done", YOLO_MESSAGE["results-page"]];
    case "ready-to-submit":
      // A sign-up stops on its create button only in a test run; a prequalification always does.
      return adapter.kind === "signup" || attended
        ? ["done", message]
        : ["needs-user", "Filled up to its final step, which you submit yourself. Run it again to review it in the panel."];
    case "stopped":
      return outcome === "existing-account" ? ["done", YOLO_MESSAGE["existing-account"]]
        : outcome === "unrecognized-page" ? ["needs-user", YOLO_MESSAGE["unrecognized-page"]]
        : ["needs-user", message];
    case "parked":
      return ["needs-user", message];
    case "cancelled":
      return ["stopped", message];
    default:
      return ["failed", message];
  }
}

/**
 * The section's sites a YOLO run takes, in list order: those the ledger doesn't have as done or
 * with an account for the saved profile's email, or with `includeDone` all of them.
 */
async function yoloQueue(kind: SiteInfo["kind"], includeDone: boolean): Promise<Adapter[]> {
  const sites = yoloSites(kind);
  if (includeDone) return sites;
  const stored = await loadProfile();
  const records = stored ? ledger.records(stored.email) : {};
  return sites.filter((a) => !isDone(records[a.id]));
}

async function planYolo(kind: SiteInfo["kind"]): Promise<YoloPlan> {
  const count = (await yoloQueue(kind, false)).length;
  return { kind, count, done: yoloSites(kind).length - count, test: trial };
}

/** Validates up front, like startRun; the queue then runs on, reported as yolo:status events. */
async function startYolo(kind: SiteInfo["kind"], count: number, includeDone: boolean): Promise<void> {
  if (activeRun || yoloGoing()) throw new Error("A site is already running");
  await profileForRun();
  const queue = await yoloQueue(kind, includeDone);
  if (queue.length !== count) throw new Error("The list of sites changed. Click YOLO again.");
  if (!queue.length) throw new Error("There are no sites to run");
  const run: YoloRun = {
    kind,
    test: trial,
    startedAt: new Date().toISOString(),
    stopping: false,
    skipped: yoloSites(kind).length - queue.length,
    sites: queue.map(({ id, name }) => ({ id, name, state: "queued", reason: "" })),
  };
  yolo = run;
  publishYolo(run);
  yoloDone = runYolo(run);
}

/** Continues the section's last YOLO run, stopped or cut short, with the `count` sites it didn't get to. */
async function resumeYolo(kind: SiteInfo["kind"], count: number): Promise<void> {
  if (activeRun || yoloGoing()) throw new Error("A site is already running");
  const run = lastYoloRuns()[kind];
  const left = run ? yoloLeft(run) : [];
  if (!run || !left.length) throw new Error("That YOLO run has no sites left to run");
  if (run.test !== trial) throw new Error(run.test ? "That was a test YOLO run: continue it in test mode." : "That YOLO run wasn't a test: continue it outside test mode.");
  if (left.length !== count) throw new Error("That YOLO run changed. Click Continue again.");
  await profileForRun();
  for (const entry of left) {
    Object.assign(entry, { state: "queued", reason: "" });
    delete entry.startedAt;
    delete entry.endedAt;
  }
  delete run.endedAt;
  delete run.interrupted;
  run.stopping = false;
  run.resumedAt = new Date().toISOString();
  yolo = run;
  publishYolo(run);
  yoloDone = runYolo(run);
}

/** Runs the run's queued sites one at a time, in list order, until they end or Stop is clicked. */
async function runYolo(run: YoloRun): Promise<void> {
  for (const entry of run.sites) {
    if (entry.state !== "queued") continue;
    if (run.stopping) break;
    entry.state = "running";
    entry.startedAt = new Date().toISOString();
    publishYolo(run);
    try {
      const adapter = findAdapter(entry.id);
      // Read for each site, as the profile can change while the queue runs.
      [entry.state, entry.reason] = await runSite(adapter, await profileForRun(), true);
    } catch (err) {
      entry.state = "failed";
      entry.reason = err instanceof Error ? err.message : String(err);
    }
    entry.endedAt = new Date().toISOString();
    if (trial) console.log(`YOLO ${entry.id} ${entry.state}: ${entry.reason}`);
    publishYolo(run);
  }
  run.endedAt = new Date().toISOString();
  publishYolo(run);
}

function stopYolo(): void {
  if (!yolo || !yoloGoing() || yolo.stopping) return;
  yolo.stopping = true;
  publishYolo(yolo);
}

/** Only the sidebar's own page may call the privileged IPC handlers. */
function fromSidebar(event: IpcMainInvokeEvent | IpcMainEvent): void {
  if (event.sender !== sidebar.webContents) throw new Error("IPC from untrusted sender");
}

function registerIpc(): void {
  registerGmailIpc(fromSidebar, (status) => sidebar.webContents.send("gmail:status", status));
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
  // A sidebar loaded again mid-run (a reload) shows the run's banner and Stop again from this.
  ipcMain.handle("run:current", (event): RunStatus | null => {
    fromSidebar(event);
    return activeRun?.status ?? null;
  });
  ipcMain.on("run:resume", (event) => {
    fromSidebar(event);
    activeRun?.resume?.();
  });
  ipcMain.on("run:cancel", (event) => {
    fromSidebar(event);
    // Stopping a YOLO run's site stops the queue too.
    stopYolo();
    if (!activeRun) return;
    activeRun.controller.abort(new Error("Cancelled"));
    site.webContents.stop();
  });
  ipcMain.handle("yolo:plan", async (event, kind: unknown) => {
    fromSidebar(event);
    if (!isKind(kind)) throw new Error(`Unknown kind of site "${kind}"`);
    return planYolo(kind);
  });
  ipcMain.handle("yolo:start", async (event, kind: unknown, count: unknown, includeDone: unknown) => {
    fromSidebar(event);
    if (!isKind(kind) || typeof count !== "number" || typeof includeDone !== "boolean") throw new Error("Bad YOLO request");
    await startYolo(kind, count, includeDone);
  });
  ipcMain.handle("yolo:resume", async (event, kind: unknown, count: unknown) => {
    fromSidebar(event);
    if (!isKind(kind) || typeof count !== "number") throw new Error("Bad YOLO request");
    await resumeYolo(kind, count);
  });
  ipcMain.on("yolo:stop", (event) => {
    fromSidebar(event);
    stopYolo();
  });
  ipcMain.handle("yolo:last", (event) => {
    fromSidebar(event);
    return lastYoloRuns();
  });
  ipcMain.handle("ledger:get", async (event) => {
    fromSidebar(event);
    const stored = await loadProfile();
    return stored ? ledger.records(stored.email) : {};
  });
  ipcMain.handle("theme:get", (event) => {
    fromSidebar(event);
    return nativeTheme.themeSource;
  });
  ipcMain.handle("theme:set", async (event, theme: unknown) => {
    fromSidebar(event);
    if (!isTheme(theme)) throw new Error(`Unknown theme "${theme}"`);
    await saveTheme(theme);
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
  await ui.executeJavaScript(`document.querySelector("[name=email]").closest("label").scrollIntoView({ block: "start" })`);
  await shot("2-profile-form-username");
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
  // Gmail's card, its states shown as the main process would push them; nothing is saved.
  await ui.executeJavaScript(`document.querySelector(".sidebar").scrollTop = 0; document.querySelector("#gmail-card .gmail-actions button").click()`);
  await shot("7-gmail-setup");
  await ui.executeJavaScript(`document.querySelector("#gmail-card .gmail-actions .secondary").click()`);
  const gmail = { clientId: "123456789012-example.apps.googleusercontent.com", connected: false, account: null, connecting: false };
  ui.send("gmail:status", gmail);
  await shot("7a-gmail-not-connected");
  ui.send("gmail:status", { ...gmail, connecting: true });
  await shot("7b-gmail-signing-in");
  ui.send("gmail:status", { ...gmail, connected: true, account: "you@gmail.com" });
  await shot("7c-gmail-connected");
  await snapshotThemes(shot);
  console.log(`SNAPSHOTS ${dir}`);
}

/** A made-up profile for the theme shots, saved only to the snapshot's own temp folder. */
const SAMPLE_PROFILE = {
  firstName: "Sam", middleName: "", lastName: "Sample", dateOfBirth: "1990-01-01", ssn: "000000000", email: "sam@example.com",
  phone: "5555550100", phoneType: "mobile", addressLine1: "1 Example Street", addressLine2: "", city: "Springfield", state: "IL", zip: "00000",
  annualIncome: 50000, netAnnualIncome: null, benefitIncome: "no", monthlyHousingPayment: 1000, housingStatus: "rent", employmentStatus: "employed",
  occupation: "Teacher", bankAccounts: "checking", cashAdvance: "no", usCitizen: "yes", otherCitizenship: "no", preferredLanguage: "english",
  accountPassword: "", securityAnswer: "", savedAnswers: [],
} as unknown as ProfileInput;

/**
 * The main screen in the Light and Dark themes, picked in the sidebar's theme control as a
 * user would: the YOLO confirmation, the profile editor, and every run and YOLO badge.
 */
async function snapshotThemes(shot: (name: string) => Promise<void>): Promise<void> {
  const ui = sidebar.webContents;
  const js = (code: string) => ui.executeJavaScript(code);
  const both = async (name: string) => {
    for (const theme of ["light", "dark"]) {
      await js(`(() => { const t = document.getElementById("theme"); t.value = "${theme}"; t.dispatchEvent(new Event("change")); })()`);
      await shot(`8-${theme}-${name}`);
    }
  };
  await saveProfile(SAMPLE_PROFILE);
  ui.reload();
  await new Promise<void>((resolve) => ui.once("did-finish-load", () => resolve()));
  while (!(await js(`!!document.querySelector("#sites .site")`))) await new Promise((resolve) => setTimeout(resolve, 100));
  await js(`document.getElementById("yolo").click()`);
  while (!(await js(`!document.getElementById("yolo-confirm").hidden`))) await new Promise((resolve) => setTimeout(resolve, 100));
  await both("yolo-confirm");
  await js(`document.getElementById("yolo-cancel").click(); document.getElementById("profile-edit").click()`);
  await both("profile-form");
  await js(`document.querySelector(".profile-form [name=bankAccounts][value=checking]").scrollIntoView({ block: "center" })`);
  await both("profile-form-choices");
  await js(`document.querySelector(".profile-form .secondary").click()`);
  const prequal = adapters.filter((a) => (a.kind ?? "prequal") === "prequal");
  const states: RunState[] = ["running", "needs-user", "ready-to-submit", "failed", "submitted", "stopped"];
  states.forEach((state, i) => sendStatus(prequal[i + 1]!.id, state, `Sample ${state} status`));
  const now = Date.now();
  const at = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  const yoloStates: YoloState[] = ["done", "needs-user", "failed", "stopped", "running", "queued", "queued"];
  const run: YoloRun = {
    kind: "prequal", test: false, startedAt: at(12), stopping: false,
    sites: yoloStates.map((state, i) => ({
      id: prequal[i]!.id, name: prequal[i]!.name, state, reason: state === "queued" || state === "running" ? "" : `Sample ${state} reason`,
      ...(state === "queued" ? {} : { startedAt: at(12 - i * 2) }),
      ...(state === "queued" || state === "running" ? {} : { endedAt: at(11 - i * 2) }),
    })),
  };
  ui.send("yolo:status", run);
  await js(`document.querySelector(".sidebar").scrollTop = 0`);
  await both("badges");
  await js(`document.getElementById("yolo-card").scrollIntoView({ block: "start" })`);
  await both("yolo-badges");
}

/**
 * `--test-yolo`: runs a YOLO run of the named sites through the sidebar, as a user would: opens
 * their section, clicks YOLO, then the confirmation's start button, and waits for the queue to
 * end. A site the ledger has as done is left out, as in any YOLO run. `--resume` clicks the
 * section's last YOLO run's Continue instead of YOLO. `--stop-after <n>` clicks Stop while the
 * n-th site runs. `--shots <dir>` saves sidebar screenshots of the section, the confirmation, the
 * queue running and its summary.
 */
async function testYoloUi(ids: string[]): Promise<void> {
  const kinds = new Set(ids.map((id) => findAdapter(id).kind ?? "prequal"));
  if (kinds.size !== 1) throw new Error("--test-yolo takes sites of one kind");
  const [kind] = kinds;
  const stopAfter = Number(option("--stop-after") ?? 0);
  const dir = option("--shots");
  const ui = sidebar.webContents;
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const js = (code: string) => ui.executeJavaScript(code);
  const click = (selector: string) => js(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const shot = async (name: string, selector?: string) => {
    if (!dir) return;
    if (selector) await js(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: "nearest" })`);
    await sleep(400);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, `${name}.png`), (await ui.capturePage()).toPNG());
  };
  await new Promise<void>((resolve) => ui.once("did-finish-load", () => resolve()));
  // The sidebar lists the sites once it has them from main.
  while (!(await js(`!!document.querySelector("#sites .site")`))) await sleep(100);
  await click("#tab-prequal");
  await shot("1-prequal-section");
  await click(`#tab-${kind}`);
  await shot(`1-${kind}-section`);
  await click(process.argv.includes("--resume") ? "#yolo-resume" : "#yolo");
  while (!(await js(`!document.getElementById("yolo-confirm").hidden`))) await sleep(100);
  console.log(`YOLO CONFIRM ${await js(`document.getElementById("yolo-confirm-message").innerText`)}`);
  await shot("2-confirm");
  await click("#yolo-go");
  for (let waited = 0; !yoloDone; waited += 100) {
    if (waited > 10_000) throw new Error(`The YOLO run didn't start: ${await js(`document.querySelector("#log li:last-child")?.innerText`)}`);
    await sleep(100);
  }
  let shotRunning = false;
  while (yoloGoing()) {
    const running = yolo!.sites.findIndex((s) => s.state === "running");
    if (running + 1 === stopAfter && !yolo!.stopping) {
      await click("#yolo-stop");
      await shot("3-stopping", "#yolo-card");
    }
    if (running === 1 && !shotRunning) {
      shotRunning = true;
      await shot("3-running", "#yolo-card");
    }
    await sleep(250);
  }
  await yoloDone;
  await shot("4-summary", "#yolo-card");
  console.log(`YOLO SUMMARY ${yoloFile(yolo!)}`);
}

app.whenReady().then(async () => {
  registerIpc();
  loadTheme();
  setMenu();
  createWindow();
  const snapshotIndex = process.argv.indexOf("--snapshot");
  if (snapshotIndex !== -1) {
    await snapshotUi(process.argv[snapshotIndex + 1] ?? path.join(app.getPath("temp"), "prequal-snapshots"));
    app.quit();
    return;
  }
  if (testYoloIds) {
    try {
      await testYoloUi(testYoloIds);
    } catch (err) {
      console.error(err);
      app.exit(1);
      return;
    }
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
