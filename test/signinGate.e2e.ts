// The real app, built as `node build.mjs` builds it but signing in to a stand-in for the user pool
// and the backend (fakeCognito.ts), launched with its own home folder and a mock keychain so it
// never touches the real profiles, and driven over the DevTools protocol as a user would: nothing
// of a profile, its sites, runs, Activity or Gmail shows, or is answered to the window, until an
// account is signed in; no other page can be loaded in the window to ask for it; signing out hides
// it all again and keeps it on disk; a second account on the same computer sees none of the first's
// profiles. PQ_SHOTS=<dir> keeps a screenshot of each screen, in Light and Dark.
import { app } from "electron";
import { build, type BuildOptions } from "esbuild";
import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { keepInBackground } from "../src/main/background";
import type { ProfileInput } from "../src/shared/types";
import { check, finish } from "./e2eChecks";
import { FakeCognito, POOL_ID, TRIAL_ACCOUNT } from "./fakeCognito";

keepInBackground();

const root = path.join(__dirname, "..");
const shots = process.env.PQ_SHOTS ? path.resolve(process.env.PQ_SHOTS) : null;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const MAIN = { email: "sam@example.com", password: "Correct-Horse-9-Battery" };
const SECOND = { email: "alex@example.com", password: "Another-Horse-7-Staple" };
const ENDED = { email: "pat@example.com", password: "Third-Horse-5-Battery" };
const NEW = { email: "new@example.com", password: "Correct-Horse-9-Battery" };

/** A made-up profile, saved through the app as its editor saves it; what must never show signed out. */
const PROFILE = {
  firstName: "Sam", middleName: "", lastName: "Sample", nameSuffix: "", dateOfBirth: "1990-01-01", ssn: "000004321", email: "sam@example.com",
  phone: "5555550100", phoneType: "mobile", addressLine1: "1 Example Street", addressLine2: "", city: "Springfield", state: "IL", zip: "00000",
  annualIncome: 50000, netAnnualIncome: 38000, incomePeriod: "annual", netIncomePeriod: "annual", benefitIncome: "no", monthlyHousingPayment: 1000, housingStatus: "rent", employmentStatus: "employed",
  occupation: "Teacher", bankAccounts: "checking", cashAdvance: "no", usCitizen: "yes", otherCitizenship: "no", preferredLanguage: "english",
  accountPassword: "", securityAnswer: "", savedAnswers: [], siteAnswers: [],
} as unknown as ProfileInput;
/** What of it the window may show only to its account. */
const PRIVATE = ["Sam Sample", "1 Example Street", "4321"];

/** One page of the app, over the DevTools protocol: evaluate, and screenshot. */
class Page {
  private next = 0;
  private readonly waiting = new Map<number, { resolve(value: unknown): void; reject(err: Error): void }>();
  constructor(private readonly socket: WebSocket) {
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data)) as { id?: number; result?: unknown; error?: { message: string } };
      const call = message.id === undefined ? undefined : this.waiting.get(message.id);
      if (!call) return;
      this.waiting.delete(message.id!);
      if (message.error) call.reject(new Error(message.error.message));
      else call.resolve(message.result);
    });
  }

  static async open(port: number): Promise<Page> {
    for (let waited = 0; ; waited += 200) {
      try {
        const pages = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as Array<{ url: string; webSocketDebuggerUrl: string }>;
        const sidebar = pages.find((p) => p.url.includes("renderer/index.html"));
        if (sidebar) {
          const socket = new WebSocket(sidebar.webSocketDebuggerUrl);
          await new Promise((resolve, reject) => {
            socket.addEventListener("open", resolve, { once: true });
            socket.addEventListener("error", () => reject(new Error("The page's DevTools socket didn't open")), { once: true });
          });
          return new Page(socket);
        }
      } catch {
        // Not listening yet.
      }
      if (waited > 30_000) throw new Error("The app's window never opened");
      await sleep(200);
    }
  }

  send(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    const id = ++this.next;
    this.socket.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.waiting.set(id, { resolve, reject }));
  }

  /** `code`'s value in the page, awaited. */
  async js<T = unknown>(code: string): Promise<T> {
    const answer = (await this.send("Runtime.evaluate", { expression: code, awaitPromise: true, returnByValue: true })) as { result: { value?: T }; exceptionDetails?: { exception?: { description?: string }; text: string } };
    if (answer.exceptionDetails) throw new Error(`In the page: ${answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text}`);
    return answer.result.value as T;
  }

  /** Waits until `code` is true in the page, saying what it waited for if it never is. */
  async until(code: string, what: string, limitMs = 20_000): Promise<void> {
    for (let waited = 0; ; waited += 100) {
      if (await this.js<boolean>(`(() => { try { return !!(${code}); } catch { return false; } })()`)) return;
      if (waited > limitMs) throw new Error(`Waited ${limitMs / 1000} s for ${what}; the window says: ${(await this.text()).slice(0, 400)}`);
      await sleep(100);
    }
  }

  /** What the window shows, as a user reads it. */
  text(): Promise<string> {
    return this.js<string>("document.body.innerText");
  }

  /** Screenshots the window as `name`, in Light and Dark, when PQ_SHOTS asks. */
  async shot(name: string): Promise<void> {
    if (!shots) return;
    for (const theme of ["light", "dark"]) {
      await this.js(`window.api.setTheme(${JSON.stringify(theme)})`);
      // The pointer off the page, so wherever the real one is, nothing shows as hovered.
      await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 0, y: 0 });
      await sleep(400);
      const { data } = (await this.send("Page.captureScreenshot", { format: "png" })) as { data: string };
      writeFileSync(path.join(shots, `${name}-${theme}.png`), Buffer.from(data, "base64"));
    }
    await this.js(`window.api.setTheme("system")`);
  }

  close(): void {
    this.socket.close();
  }
}

/** The app, launched with its own home folder: its userData, auth.json and profiles are that folder's alone. */
class App {
  private constructor(
    private readonly child: ChildProcess,
    readonly page: Page,
    private readonly output: () => string,
  ) {}

  static async launch(built: string, home: string): Promise<App> {
    const env = { ...process.env, HOME: home, CFFIXED_USER_HOME: home, PQ_UPDATES: "0" };
    const child = spawn(process.execPath, [built, "--use-mock-keychain", "--remote-debugging-port=0"], { env, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout!.on("data", (d) => (output += d));
    child.stderr!.on("data", (d) => (output += d));
    for (let waited = 0; !/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/.test(output); waited += 100) {
      if (child.exitCode !== null || waited > 30_000) throw new Error(`The app didn't start:\n${output}`);
      await sleep(100);
    }
    const port = Number(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/.exec(output)![1]);
    const page = await Page.open(port);
    await page.until(`document.readyState === "complete"`, "the window to load");
    return new App(child, page, () => output);
  }

  /** Quits it as the user does, and waits for it to end. */
  async quit(): Promise<void> {
    this.page.close();
    if (this.child.exitCode !== null) return;
    const ended = new Promise((resolve) => this.child.once("exit", resolve));
    this.child.kill("SIGTERM");
    await Promise.race([ended, sleep(15_000)]);
    if (this.child.exitCode === null) {
      this.child.kill("SIGKILL");
      throw new Error(`The app didn't quit:\n${this.output().slice(-2000)}`);
    }
  }
}

/** A command-line run of the app in `home`, as a worker's: its exit code and what it printed. */
async function commandLine(built: string, home: string, args: string[], limitMs = 60_000): Promise<{ code: number | null; output: string }> {
  const env = { ...process.env, HOME: home, CFFIXED_USER_HOME: home, PQ_UPDATES: "0" };
  const child = spawn(process.execPath, [built, "--use-mock-keychain", ...args], { env, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  child.stdout!.on("data", (d) => (output += d));
  child.stderr!.on("data", (d) => (output += d));
  const code = await Promise.race([new Promise<number | null>((resolve) => child.once("exit", resolve)), sleep(limitMs).then(() => "timed out" as const)]);
  if (code === "timed out") {
    child.kill("SIGKILL");
    throw new Error(`${args.join(" ")} didn't end in ${limitMs / 1000} s:\n${output.slice(-2000)}`);
  }
  return { code, output };
}

/** The fields of the form the window shows, filled as typed, and the form sent with its button. */
async function fill(page: Page, values: Record<string, string>, submit: string): Promise<void> {
  await page.js(`(() => {
    const visible = (el) => el.getClientRects().length > 0;
    const values = ${JSON.stringify(values)};
    for (const [name, value] of Object.entries(values)) {
      const input = [...document.querySelectorAll("input[name=" + name + "]")].find(visible);
      if (!input) throw new Error("No " + name + " field shows");
      if (input.type === "checkbox") input.checked = value === "on";
      else input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    const named = [...document.querySelectorAll("button")].filter((b) => visible(b) && b.textContent.trim() === ${JSON.stringify(submit)});
    const button = named.find((b) => b.type === "submit") ?? named[0];
    if (!button) throw new Error("No " + ${JSON.stringify(submit)} + " button shows");
    button.click();
  })()`);
}

/** Clicks the button the window shows with this text. */
async function click(page: Page, text: string): Promise<void> {
  await page.until(`[...document.querySelectorAll("button")].some((b) => b.getClientRects().length && b.textContent.trim() === ${JSON.stringify(text)})`, `a ${text} button`);
  await page.js(`[...document.querySelectorAll("button")].find((b) => b.getClientRects().length && b.textContent.trim() === ${JSON.stringify(text)}).click()`);
}

/** Signs in as a user does: the sign-in form, opened if the window shows its button first. */
async function signIn(page: Page, who: { email: string; password: string }): Promise<void> {
  const showing = await page.js<boolean>(`[...document.querySelectorAll("input[name=password]")].some((i) => i.getClientRects().length > 0)`);
  if (!showing) await click(page, "Sign in");
  await fill(page, { email: who.email, password: who.password }, "Sign in");
}

const SIGNED_IN = `!!document.querySelector("#account-sign-out") && document.querySelector("#account-sign-out").getClientRects().length > 0`;

/** Every request a signed-out window could make for an account's data, each answered or refused by the main process. */
const DATA_CALLS = ["getProfile()", "getProfiles()", "listSites()", "siteLedger()", "profileProgress()", "lastYoloRuns()", "currentRun()", "getGmail()", "warnings()", "getHealth()", "revealSecret('ssn')"];
const answers = (page: Page) => page.js<Record<string, string>>(`Promise.all(${JSON.stringify(DATA_CALLS)}.map((call) => new Function("api", "return api." + call)(window.api).then(() => "answered", (err) => "refused: " + err.message))).then((all) => Object.fromEntries(${JSON.stringify(DATA_CALLS)}.map((c, i) => [c, all[i]])))`);

/** That the window shows nothing of an account and the main process answers it none: the sign-in screen alone. */
async function nothingShown(page: Page, where: string): Promise<void> {
  const text = await page.text();
  for (const value of PRIVATE) assert.ok(!text.includes(value), `${where}: the window shows "${value}":\n${text.slice(0, 600)}`);
  assert.equal(await page.js<number>(`document.querySelectorAll("#sites .site").length`), 0, `${where}: the window lists sites`);
  assert.ok(await page.js<boolean>(`!!document.getElementById("gate") && !document.getElementById("gate").hidden`), `${where}: the sign-in screen isn't showing`);
  assert.ok(await page.js<boolean>(`[...document.querySelectorAll(".sidebar, .stage")].every((el) => el.hidden || !el.getClientRects().length)`), `${where}: the sidebar or stage shows`);
  for (const [call, answer] of Object.entries(await answers(page))) assert.match(answer, /^refused: .*[Ss]ign in/, `${where}: ${call} was ${answer}`);
}

app.on("window-all-closed", () => {});

void app.whenReady().then(async () => {
  const fake = new FakeCognito();
  await fake.start();
  fake.addUser(MAIN.email, MAIN.password).termsAccepted = "2026-10";
  fake.addUser(SECOND.email, SECOND.password).termsAccepted = "2026-10";
  const ended = fake.addUser(ENDED.email, ENDED.password);
  ended.termsAccepted = "2026-10";
  ended.account = { ...TRIAL_ACCOUNT, state: "EXPIRED", access: { allowed: false, reason: "trial_ended" }, trial: { ...TRIAL_ACCOUNT.trial, endsAt: "2026-10-13T01:30:00Z", remainingSeconds: 0 } };
  const dir = mkdtempSync(path.join(tmpdir(), "prequal-signin-gate-"));
  const home = path.join(dir, "home");
  const built = path.join(dir, "app");
  mkdirSync(home, { recursive: true });
  if (shots) mkdirSync(shots, { recursive: true });
  let stopped = false;
  let open: App | null = null;
  const launch = async () => (open = await App.launch(built, home));
  const quit = async () => {
    await open?.quit();
    open = null;
  };
  try {
    await check("builds the app against the stand-in backend", async () => {
      mkdirSync(path.join(built, "renderer"), { recursive: true });
      // Its name, so it uses the app's own (mock) Keychain key, as `electron .` does.
      writeFileSync(path.join(built, "package.json"), JSON.stringify({ name: "prequal-checker", main: "main.js" }));
      const backend = { environment: "dev", endpoints: { apiUrl: fake.url, region: "us-east-1", userPoolId: POOL_ID, userPoolClientId: "testclient", cognitoUrl: `${fake.url}/` } };
      const common: BuildOptions = { bundle: true, logLevel: "warning", external: ["electron"] };
      await Promise.all([
        build({ ...common, entryPoints: [path.join(root, "src/main/main.ts")], outfile: path.join(built, "main.js"), platform: "node", format: "cjs", define: { __PQ_BACKEND__: JSON.stringify(backend), __PQ_BUILD__: JSON.stringify("internal") } }),
        build({ ...common, entryPoints: [path.join(root, "src/preload/preload.ts")], outfile: path.join(built, "preload.js"), platform: "node", format: "cjs" }),
        build({ ...common, entryPoints: [path.join(root, "src/renderer/renderer.ts")], outfile: path.join(built, "renderer/renderer.js"), platform: "browser", format: "iife" }),
      ]);
      for (const file of ["index.html", "styles.css"]) cpSync(path.join(root, "src/renderer", file), path.join(built, "renderer", file));
    }, 240_000);

    await check("a new install opens to the sign-in screen alone, and the main process answers nothing of an account", async () => {
      const { page } = await launch();
      await page.until(`!!document.querySelector("input[name=password]")?.getClientRects().length`, "the sign-in form");
      await nothingShown(page, "a new install");
      await page.shot("1-sign-in");
    });

    await check("a wrong password and a missing field are said on the form, and nothing opens", async () => {
      const { page } = open!;
      await fill(page, { email: MAIN.email, password: "Not-The-Password-1" }, "Sign in");
      await page.until(`[...document.querySelectorAll(".form-error")].some((e) => !e.hidden && e.textContent.includes("don't match"))`, "the wrong password's error");
      await page.shot("2-sign-in-wrong-password");
      await fill(page, { email: "", password: "" }, "Sign in");
      await page.until(`[...document.querySelectorAll(".form-error")].some((e) => !e.hidden && e.textContent.includes("Enter your email"))`, "the missing email's error");
      await nothingShown(page, "after a wrong password");
    });

    await check("Create account shows its form with the password rules and the terms, and says what is missing", async () => {
      const { page } = open!;
      await click(page, "Create account");
      await page.until(`!!document.querySelector("input[name=agree]")?.getClientRects().length`, "the terms checkbox");
      await page.shot("3-create-account");
      await fill(page, { email: "new@example.com", password: "short" }, "Create account");
      await page.until(`[...document.querySelectorAll(".form-error")].some((e) => !e.hidden && e.textContent.includes("12 characters"))`, "the weak password's error");
      await page.shot("4-create-account-errors");
      await fill(page, { email: "new@example.com", password: "Correct-Horse-9-Battery", agree: "off" }, "Create account");
      await page.until(`[...document.querySelectorAll(".form-error")].some((e) => !e.hidden && e.textContent.includes("Tick the box"))`, "the terms' error");
      await click(page, "Sign in");
      await click(page, "Forgot password?");
      await page.until(`[...document.querySelectorAll("button")].some((b) => b.getClientRects().length && b.textContent.trim() === "Send code")`, "the forgot password form");
      await page.shot("5-forgot-password");
      await click(page, "Back to sign in");
      await nothingShown(page, "on the account forms");
    });

    await check("signed in, the app opens with the account's profile, saved as the editor saves it", async () => {
      const { page } = open!;
      await signIn(page, MAIN);
      await page.until(SIGNED_IN, "the signed-in app");
      await page.until(`document.querySelectorAll("#sites .site").length > 0`, "the site list");
      await page.js(`window.api.saveProfile(${JSON.stringify(PROFILE)})`);
      await page.js(`location.reload()`);
      await page.until(`document.body.innerText.includes("Sam Sample")`, "the saved profile on its card");
      await page.shot("6-signed-in");
    });

    await check("the window keeps to the app's own page: a script or a link loads no other page in it, nor does a new window open", async () => {
      const { page } = open!;
      // A page that, loaded in the window, would read the profile's SSN through the preload's api.
      const evil = path.join(dir, "evil.html");
      writeFileSync(evil, `<!doctype html><title>evil</title><script>window.api && window.api.revealSecret("ssn").then((ssn) => (document.title = "evil " + ssn), (err) => (document.title = "evil refused: " + err.message))</script>`);
      const url = pathToFileURL(evil).href;
      const onAppPage = async (how: string) => {
        await sleep(1500);
        const now = await page.js<{ href: string; title: string; api: boolean }>(`({ href: location.href, title: document.title, api: typeof window.api === "object" })`);
        assert.ok(now.href.endsWith("/renderer/index.html"), `${how}: the window went to ${now.href} ("${now.title}")`);
        assert.equal(now.title, "OneProfile", `${how}: the window's page is "${now.title}"`);
        assert.ok(now.api, `${how}: the window lost its api`);
      };
      await page.js(`location.href = ${JSON.stringify(url)}`);
      await onAppPage("a script setting location");
      await page.js(`(() => { const a = document.createElement("a"); a.href = ${JSON.stringify(url)}; document.body.append(a); a.click(); a.remove(); })()`);
      await onAppPage("a link clicked");
      assert.equal(await page.js(`window.open(${JSON.stringify(url)})`), null, "a new window opened");
      assert.equal(await page.js(`window.open("https://example.com/")`), null, "a new window opened");
      await page.until(`document.body.innerText.includes("Sam Sample")`, "the profile still on its card");
    });

    await check("signing out shows the sign-in screen alone, and the main process answers nothing of the account", async () => {
      const { page } = open!;
      await click(page, "Sign out");
      await page.until(`!!document.getElementById("gate") && !document.getElementById("gate").hidden && !!document.querySelector("input[name=password]")?.getClientRects().length`, "the sign-in screen", 10_000).catch(async (err: unknown) => {
        await page.shot("7-signed-out-before-the-fix");
        throw err;
      });
      await nothingShown(page, "after signing out");
      await page.shot("7-signed-out");
    });

    await check("opened again signed out, it shows the sign-in screen alone; the profile is still on disk", async () => {
      await quit();
      const { page } = await launch();
      await page.until(`!!document.querySelector("input[name=password]")?.getClientRects().length`, "the sign-in form");
      await nothingShown(page, "opened again");
      const profiles = path.join(home, "Library", "Application Support", "prequal-checker", "profiles");
      assert.ok(readdirSync(profiles).some((id) => existsSync(path.join(profiles, id, "profile.bin"))), "the encrypted profile is still on disk");
    });

    await check("another account on this computer sees none of the first's profiles: a new empty one of its own", async () => {
      const { page } = open!;
      await signIn(page, SECOND);
      await page.until(SIGNED_IN, "the second account's app");
      await page.until(`document.querySelectorAll("#sites .site").length > 0`, "the site list");
      const text = await page.text();
      for (const value of PRIVATE) assert.ok(!text.includes(value), `the second account sees "${value}"`);
      const profiles = await page.js<{ profiles: Array<{ name: string }> }>(`window.api.getProfiles()`);
      assert.deepEqual(profiles.profiles.map((p) => p.name), ["Profile 1"], "its own profile alone");
      assert.equal(await page.js(`window.api.getProfile()`), null, "its profile is empty");
      await page.shot("8-second-account");
      await click(page, "Sign out");
      await page.until(`!!document.querySelector("input[name=password]")?.getClientRects().length`, "the sign-in screen");
    });

    await check("an account whose trial ended gets the plan step, and nothing of the app", async () => {
      const { page } = open!;
      await signIn(page, ENDED);
      await page.until(`document.body.innerText.includes("Choose a plan to go on") && document.body.innerText.includes("OneProfile Pro")`, "the plan step");
      await nothingShown(page, "the plan step");
      await page.shot("9-plan-step");
      await click(page, "Sign out");
      await page.until(`!!document.querySelector("input[name=password]")?.getClientRects().length`, "the sign-in screen");
    });

    await check("a new account goes from Create account to its trial step, then to the app with a new empty profile", async () => {
      const { page } = open!;
      await click(page, "Create account");
      await fill(page, { email: NEW.email, password: NEW.password, agree: "on" }, "Create account");
      await page.until(`document.body.innerText.includes("Welcome to OneProfile") && document.body.innerText.includes("Pro trial")`, "the trial step");
      await nothingShown(page, "the trial step");
      await page.shot("10-new-account-trial");
      await click(page, "Start using OneProfile");
      await page.until(SIGNED_IN, "the new account's app");
      const profiles = await page.js<{ profiles: Array<{ name: string }> }>(`window.api.getProfiles()`);
      assert.deepEqual(profiles.profiles.map((p) => p.name), ["Profile 1"], "a new empty profile of its own");
      assert.equal(await page.js(`window.api.getProfile()`), null);
      await click(page, "Sign out");
      await page.until(`!!document.querySelector("input[name=password]")?.getClientRects().length`, "the sign-in screen");
    });

    await check("signed out, a command-line run and a spool runner read no profile and end, saying why", async () => {
      await quit();
      const skip = await commandLine(built, home, ["--skip-site", "bank-of-america", "--reason", "a test"]);
      assert.equal(skip.code, 1, skip.output);
      assert.match(skip.output, /No OneProfile account is signed in on this computer/);
      const spool = path.join(dir, "spool");
      mkdirSync(spool, { recursive: true });
      const runner = await commandLine(built, home, ["--yolo-spool", spool, "--test-mode"]);
      assert.equal(runner.code, 1, runner.output);
      assert.match(runner.output, /No OneProfile account is signed in on this computer/);
    });

    await check("the first account, signed in again, has its profile back as it was, and a command-line run uses it", async () => {
      const { page } = await launch();
      await signIn(page, MAIN);
      await page.until(`document.body.innerText.includes("Sam Sample")`, "the first account's profile");
      const profiles = await page.js<{ profiles: Array<{ name: string }> }>(`window.api.getProfiles()`);
      assert.equal(profiles.profiles.length, 1, "its own profile alone");
      // The app closed signed in: a command-line run opens on its sign-in and the backend's answer, as a worker's does.
      await quit();
      const skip = await commandLine(built, home, ["--skip-site", "bank-of-america", "--reason", "a test"]);
      assert.equal(skip.code, 0, skip.output);
      assert.match(skip.output, /SKIP bank-of-america left out for this profile/);
    });

    await check("offline within the day the backend last let the account in, the app opens signed in as it was", async () => {
      await fake.stop();
      stopped = true;
      const { page } = await launch();
      await page.until(`document.body.innerText.includes("Sam Sample")`, "the profile, offline");
      await page.until(SIGNED_IN, "the signed-in app, offline");
    });
  } finally {
    await quit().catch(() => undefined);
    if (!stopped) await fake.stop();
    rmSync(dir, { recursive: true, force: true });
  }
  finish();
});
