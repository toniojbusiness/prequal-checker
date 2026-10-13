// The request filter (src/main/requestFilter.ts) inside Electron, over local pages served under
// made-up hosts: a first-party-only load still draws a form whose scripts come from the site and
// an allowlisted CDN, while a third-party tracker, an off-domain redirect and a popup are blocked
// and logged, and a blocked-domains host is never requested, first-party-only or not.
import { app, BrowserWindow, session } from "electron";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { RequestFilter } from "../src/main/requestFilter";
import { keepInBackground } from "../src/main/background";

// Never in front of what the user is doing, nor in the Dock (background.ts).
keepInBackground();

const HOSTS = ["shop.test", "static.shop.test", "cdn.jsdelivr.net", "ads.tracker.test", "cdn.flagged.test", "elsewhere.test"];
// Every made-up host is this machine: nothing here leaves it.
app.commandLine.appendSwitch("host-resolver-rules", HOSTS.map((host) => `MAP ${host} 127.0.0.1`).join(", "));

/** The hosts the server was asked for, as each request named it. */
const asked: string[] = [];
let port = 0;
const at = (host: string, rest = "/") => `http://${host}:${port}${rest}`;

const server = createServer((req, res) => {
  const host = (req.headers.host ?? "").replace(/:\d+$/, "");
  asked.push(host);
  const send = (type: string, body: string) => res.writeHead(200, { "content-type": type }).end(body);
  if (host === "shop.test" && req.url === "/form") {
    return send("text/html", `<!doctype html><title>Create account</title><main id="root"></main>
      <script src="${at("cdn.jsdelivr.net", "/lib.js")}"></script>
      <script src="${at("static.shop.test", "/app.js")}"></script>
      <img src="${at("ads.tracker.test", "/pixel.gif")}">
      <script src="${at("cdn.flagged.test", "/x.js")}"></script>`);
  }
  if (host === "shop.test" && req.url === "/away") return res.writeHead(302, { location: at("elsewhere.test") }).end();
  if (host === "shop.test" && req.url === "/popup") return send("text/html", `<!doctype html><button onclick="window.open('${at("elsewhere.test", "/ad")}')">Open</button>`);
  if (host === "cdn.jsdelivr.net") return send("text/javascript", `window.drawForm = (root) => { root.innerHTML = '<form><label for="em">Email</label><input id="em" type="email"><button>Create account</button></form>'; };`);
  if (host === "static.shop.test") return send("text/javascript", `drawForm(document.getElementById("root"));`);
  return send("text/plain", "ok");
});

const results: Array<[string, string | null]> = [];
async function check(name: string, body: () => Promise<void>): Promise<void> {
  try {
    await body();
    results.push([name, null]);
  } catch (err) {
    results.push([name, err instanceof Error ? err.stack ?? err.message : String(err)]);
  }
}

let made = 0;
/** A hidden window in fresh storage whose requests `filter` filters, open on shop.test. */
function windowFor(filter: RequestFilter): BrowserWindow {
  const partition = `request-filter-${++made}`;
  filter.watch(session.fromPartition(partition));
  const win = new BrowserWindow({ show: false, width: 800, height: 600, webPreferences: { partition, sandbox: true, contextIsolation: true } });
  filter.open(win.webContents, { allowedDomains: ["shop.test"] });
  return win;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

app.on("window-all-closed", () => {});

app.whenReady().then(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
  const logFile = path.join(mkdtempSync(path.join(tmpdir(), "pq-filter-")), "blocked-hosts", "run.txt");

  await check("a first-party-only load draws the form from the site and an allowlisted CDN, blocking the tracker and the blocked-domains host", async () => {
    asked.length = 0;
    const filter = new RequestFilter({ blockedHosts: ["flagged.test"], firstPartyOnly: true, logFile });
    const win = windowFor(filter);
    try {
      await win.loadURL(at("shop.test", "/form"));
      await sleep(300);
      assert.equal(await win.webContents.executeJavaScript(`!!document.querySelector("form input[type=email]")`), true, "the form is drawn");
      assert.ok(asked.includes("cdn.jsdelivr.net") && asked.includes("static.shop.test"), `the site's and the CDN's scripts load: ${asked.join(", ")}`);
      assert.ok(!asked.includes("ads.tracker.test"), "the tracker is never requested");
      assert.ok(!asked.includes("cdn.flagged.test"), "the blocked-domains host is never requested");
      assert.equal(filter.blocked.get("ads.tracker.test"), "third-party");
      assert.equal(filter.blocked.get("cdn.flagged.test"), "blocked-domains");
      const logged = readFileSync(logFile, "utf8");
      assert.match(logged, /^ads\.tracker\.test\tthird-party$/m);
      assert.match(logged, /^cdn\.flagged\.test\tblocked-domains$/m);
      assert.doesNotMatch(logged, /shop\.test\t|jsdelivr/, "only blocked hosts are logged");
    } finally {
      win.destroy();
    }
  });

  await check("a first-party-only load stops a redirect off the site's domain and logs it", async () => {
    asked.length = 0;
    const filter = new RequestFilter({ blockedHosts: [], firstPartyOnly: true });
    const win = windowFor(filter);
    try {
      await assert.rejects(win.loadURL(at("shop.test", "/away")), /ERR_BLOCKED_BY_CLIENT/);
      assert.ok(asked.includes("shop.test") && !asked.includes("elsewhere.test"), `elsewhere.test is never requested: ${asked.join(", ")}`);
      assert.equal(filter.blocked.get("elsewhere.test"), "redirect");
    } finally {
      win.destroy();
    }
  });

  await check("a first-party-only load opens no popup and logs it", async () => {
    asked.length = 0;
    const filter = new RequestFilter({ blockedHosts: [], firstPartyOnly: true });
    const win = windowFor(filter);
    try {
      await win.loadURL(at("shop.test", "/popup"));
      await win.webContents.executeJavaScript(`document.querySelector("button").click()`, true);
      await sleep(300);
      assert.equal(BrowserWindow.getAllWindows().length, 1, "no window opened");
      assert.ok(!asked.includes("elsewhere.test"));
      assert.equal(filter.blocked.get("elsewhere.test"), "popup");
    } finally {
      win.destroy();
    }
  });

  await check("a usual load (a real sign-up's) loads third-party hosts but never a blocked-domains one", async () => {
    asked.length = 0;
    const filter = new RequestFilter({ blockedHosts: ["flagged.test"], firstPartyOnly: false });
    const win = windowFor(filter);
    try {
      await win.loadURL(at("shop.test", "/form"));
      await sleep(300);
      assert.equal(await win.webContents.executeJavaScript(`!!document.querySelector("form input[type=email]")`), true);
      assert.ok(asked.includes("ads.tracker.test"), "the third-party host loads as usual");
      assert.ok(!asked.includes("cdn.flagged.test"), "the blocked-domains host is never requested");
      assert.deepEqual([...filter.blocked], [["cdn.flagged.test", "blocked-domains"]]);
    } finally {
      win.destroy();
    }
  });

  server.close();
  for (const [name, error] of results) console.log(`${error ? "not ok" : "ok"} - ${name}${error ? `\n${error}` : ""}`);
  app.exit(results.some(([, error]) => error) ? 1 : 0);
});
