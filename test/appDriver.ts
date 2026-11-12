// Driving the real app as a user does, for the e2e suites that launch it (signinGate.e2e.ts,
// moveFile.e2e.ts): built as `node build.mjs` builds it but against a stand-in backend
// (fakeCognito.ts), launched with its own home folder and a mock keychain so it never touches the
// real profiles, and driven over the DevTools protocol. PQ_SHOTS=<dir> keeps a screenshot of each
// screen a suite shoots, in Light and Dark.
import { build, type BuildOptions } from "esbuild";
import { type ChildProcess, spawn } from "node:child_process";
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { productName } from "../package.json";
import { dataFolderName } from "../src/main/dataFolder";
import { guardLaunch, hiddenArgs, hiddenEnv } from "../scripts/hiddenLaunch.mts";
import { POOL_ID } from "./fakeCognito";

const root = path.join(__dirname, "..");
export const shots = process.env.PQ_SHOTS ? path.resolve(process.env.PQ_SHOTS) : null;
export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The userData in `home` of the app buildApp makes, as macOS puts it: a dev build's (dataFolder.ts). */
export const userDataIn = (home: string) => path.join(home, "Library", "Application Support", dataFolderName(productName, "dev"));

/** Builds the app into `built` against the stand-in backend at `apiUrl`, its name the app's, so it uses the app's own (mock) Keychain key as `electron .` does. */
export async function buildApp(built: string, apiUrl: string): Promise<void> {
  mkdirSync(path.join(built, "renderer"), { recursive: true });
  writeFileSync(path.join(built, "package.json"), JSON.stringify({ name: "prequal-checker", main: "main.js" }));
  const backend = { environment: "dev", endpoints: { apiUrl, region: "us-east-1", userPoolId: POOL_ID, userPoolClientId: "testclient", cognitoUrl: `${apiUrl}/` } };
  const common: BuildOptions = { bundle: true, logLevel: "warning", external: ["electron"] };
  await Promise.all([
    build({ ...common, entryPoints: [path.join(root, "src/main/main.ts")], outfile: path.join(built, "main.js"), platform: "node", format: "cjs", define: { __PQ_BACKEND__: JSON.stringify(backend), __PQ_BUILD__: JSON.stringify("internal") } }),
    build({ ...common, entryPoints: [path.join(root, "src/preload/preload.ts")], outfile: path.join(built, "preload.js"), platform: "node", format: "cjs" }),
    build({ ...common, entryPoints: [path.join(root, "src/renderer/renderer.ts")], outfile: path.join(built, "renderer/renderer.js"), platform: "browser", format: "iife" }),
  ]);
  for (const file of ["index.html", "styles.css"]) cpSync(path.join(root, "src/renderer", file), path.join(built, "renderer", file));
}

/** One page of the app, over the DevTools protocol: evaluate, and screenshot. */
export class Page {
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

  /** The DevTools socket at `url`: the main process's inspector, whose `js` runs in Node. */
  static async connect(url: string): Promise<Page> {
    const socket = new WebSocket(url);
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", () => reject(new Error("The DevTools socket didn't open")), { once: true });
    });
    return new Page(socket);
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

/**
 * Starts the app in `home` as scripts/hidden-launch.mjs does (scripts/hiddenLaunch.mts): in the
 * background whatever this run's environment says, with a mock keychain, and watched on a Mac, where
 * a window of it that can be seen, or the app in front, kills it at once and says so in its output.
 */
async function hiddenSpawn(built: string, home: string, args: string[], said: (text: string) => void): Promise<ChildProcess> {
  const guard = guardLaunch((what) => said(`\nHIDDEN LAUNCH GUARD FIRED, the app was killed: ${what}\n`));
  await guard.ready;
  const env = hiddenEnv({ ...process.env, HOME: home, CFFIXED_USER_HOME: home, PQ_UPDATES: "0" });
  const child = spawn(process.execPath, hiddenArgs(built, args), { env, stdio: ["ignore", "pipe", "pipe"], detached: true });
  if (child.pid !== undefined) guard.watch(child.pid);
  child.once("exit", () => guard.stop());
  child.stdout!.on("data", (d) => said(String(d)));
  child.stderr!.on("data", (d) => said(String(d)));
  return child;
}

/** The app, launched with its own home folder: its userData, auth.json and profiles are that folder's alone. */
export class App {
  private constructor(
    private readonly child: ChildProcess,
    readonly page: Page,
    private readonly output: () => string,
    /** With `inspect`, the main process's inspector: for answering the system's own dialogs, which no page can click. */
    readonly main: Page | null,
  ) {}

  static async launch(built: string, home: string, { inspect = false } = {}): Promise<App> {
    let output = "";
    const child = await hiddenSpawn(built, home, ["--remote-debugging-port=0", ...(inspect ? ["--inspect=0"] : [])], (said) => (output += said));
    for (let waited = 0; !/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/.test(output); waited += 100) {
      if (child.exitCode !== null || waited > 30_000) throw new Error(`The app didn't start:\n${output}`);
      await sleep(100);
    }
    const port = Number(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/.exec(output)![1]);
    const page = await Page.open(port);
    await page.until(`document.readyState === "complete"`, "the window to load");
    const inspector = inspect ? /Debugger listening on (ws:\/\/\S+)/.exec(output)?.[1] : undefined;
    if (inspect && !inspector) throw new Error(`The main process's inspector didn't start:\n${output}`);
    return new App(child, page, () => output, inspector ? await Page.connect(inspector) : null);
  }

  /** Quits it as the user does, and waits for it to end. */
  async quit(): Promise<void> {
    this.page.close();
    this.main?.close();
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
export async function commandLine(built: string, home: string, args: string[], limitMs = 60_000): Promise<{ code: number | null; output: string }> {
  let output = "";
  const child = await hiddenSpawn(built, home, args, (said) => (output += said));
  const code = await Promise.race([new Promise<number | null>((resolve) => child.once("exit", resolve)), sleep(limitMs).then(() => "timed out" as const)]);
  if (code === "timed out") {
    child.kill("SIGKILL");
    throw new Error(`${args.join(" ")} didn't end in ${limitMs / 1000} s:\n${output.slice(-2000)}`);
  }
  return { code, output };
}

/** The fields of the form the window shows, filled as typed, and the form sent with its button. */
export async function fill(page: Page, values: Record<string, string>, submit: string): Promise<void> {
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
export async function click(page: Page, text: string): Promise<void> {
  await page.until(`[...document.querySelectorAll("button")].some((b) => b.getClientRects().length && b.textContent.trim() === ${JSON.stringify(text)})`, `a ${text} button`);
  await page.js(`[...document.querySelectorAll("button")].find((b) => b.getClientRects().length && b.textContent.trim() === ${JSON.stringify(text)}).click()`);
}

/** Signs in as a user does: the sign-in form, opened if the window shows its button first. */
export async function signIn(page: Page, who: { email: string; password: string }): Promise<void> {
  const showing = await page.js<boolean>(`[...document.querySelectorAll("input[name=password]")].some((i) => i.getClientRects().length > 0)`);
  if (!showing) await click(page, "Sign in");
  await fill(page, { email: who.email, password: who.password }, "Sign in");
}

export const SIGNED_IN = `!!document.querySelector("#account-sign-out") && document.querySelector("#account-sign-out").getClientRects().length > 0`;
