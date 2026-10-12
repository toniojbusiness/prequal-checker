// The sidebar's site list at scale, inside Electron: the real renderer, built here, over 1500
// made-up sites (fixtureSites) and two profiles, its api answered by test/siteListApi.ts. Its
// categories and menus, search, folding, the keyboard, a run waiting on the user, each profile's
// marks, how few rows it makes, and how fast it filters.
import { app, BrowserWindow } from "electron";
import { build } from "esbuild";
import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CATEGORIES } from "../src/shared/categories";
import { needsYou } from "../src/shared/types";
import { fixtureSites } from "../src/main/fixtureSites";
import { keepInBackground } from "../src/main/background";

// Never in front of what the user is doing, nor in the Dock (background.ts).
keepInBackground();

const COUNT = 1500;
const { sites, records, other } = fixtureSites(COUNT);
const signups = sites.filter((s) => s.kind === "signup");
const root = path.resolve(__dirname, "..");

const results: Array<[string, string | null]> = [];
async function check(name: string, body: () => Promise<void>): Promise<void> {
  try {
    await body();
    results.push([name, null]);
  } catch (err) {
    results.push([name, err instanceof Error ? err.stack ?? err.message : String(err)]);
  }
}

app.whenReady().then(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "prequal-site-list-"));
  try {
    await Promise.all([
      build({ entryPoints: [path.join(root, "src/renderer/renderer.ts")], outfile: path.join(dir, "renderer.js"), bundle: true, platform: "browser", format: "iife", logLevel: "warning" }),
      build({ entryPoints: [path.join(root, "test/siteListApi.ts")], outfile: path.join(dir, "preload.js"), bundle: true, platform: "node", format: "cjs", external: ["electron"], logLevel: "warning" }),
    ]);
    copyFileSync(path.join(root, "src/renderer/index.html"), path.join(dir, "index.html"));
    copyFileSync(path.join(root, "src/renderer/styles.css"), path.join(dir, "styles.css"));
    const win = new BrowserWindow({
      width: 1000, height: 900, show: false, paintWhenInitiallyHidden: true,
      webPreferences: { preload: path.join(dir, "preload.js"), sandbox: false, contextIsolation: true, backgroundThrottling: false, additionalArguments: [`--fixture-sites=${COUNT}`] },
    });
    await win.loadFile(path.join(dir, "index.html"));
    const js = <T = unknown>(code: string) => win.webContents.executeJavaScript(code) as Promise<T>;
    const frame = `new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`;
    for (let waited = 0; !(await js<boolean>(`!!document.querySelector("#sites .site")`)); waited += 50) {
      if (waited > 20_000) throw new Error(`The sidebar listed no sites: ${await js(`document.getElementById("log").innerText`)}`);
      await new Promise((r) => setTimeout(r, 50));
    }
    await js(`document.getElementById("tab-signup").click(); document.getElementById("sites-card").scrollIntoView({ block: "start" }); ${frame}`);
    const rendered = () => js<Array<{ key: string; text: string }>>(`[...document.querySelectorAll("#sites > li")].map((li) => ({ key: li.dataset.key, text: li.textContent }))`);
    const chip = (name: string) => js<number>(`Number(document.querySelector('#chips [data-chip="${name}"] .chip-count').textContent)`);
    const type = (text: string) => js<number>(`(() => { const f = document.getElementById("site-filter"); const t = performance.now(); f.value = ${JSON.stringify(text)}; f.dispatchEvent(new Event("input")); return performance.now() - t; })()`);
    const choose = (id: string, value: string) => js(`(() => { const s = document.getElementById("${id}"); s.value = ${JSON.stringify(value)}; s.dispatchEvent(new Event("change")); })()`);
    const focused = () => js<string | undefined>(`document.activeElement?.closest("[data-key]")?.dataset.key`);
    const press = (key: string) => js(`document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true }))`);

    await check("lists the sign-ups under a heading per category, making only the rows in view", async () => {
      const items = await rendered();
      assert.equal(await chip("all"), signups.length);
      assert.ok(items.length < 60, `${items.length} rows made for ${signups.length} sites`);
      assert.equal(items[0]!.key, "group:retail-apparel");
      const apparel = signups.filter((s) => s.category === "retail-apparel").length;
      assert.match(items[0]!.text, new RegExp(`^${CATEGORIES["retail-apparel"].name}${apparel}`));
    });

    await check("the category menu counts each category, and choosing one lists only it, without headings", async () => {
      const dental = signups.filter((s) => s.category === "dental").length;
      const options = await js<string[]>(`[...document.querySelectorAll("#site-category option")].map((o) => o.textContent)`);
      assert.ok(options.includes(`Dental (${dental})`), options.join(", "));
      assert.ok(options.includes(`All health (${signups.filter((s) => CATEGORIES[s.category].group === "Health").length})`));
      await choose("site-category", "dental");
      const items = await rendered();
      assert.equal(await chip("all"), dental);
      assert.ok(items.every((i) => i.key.startsWith("site:")), "no headings for one category");
      await choose("site-category", "all");
    });

    await check("search filters at once, matching a category's name too", async () => {
      const ms = await type("dental");
      const expected = signups.filter((s) => `${s.name} ${s.domain} ${CATEGORIES[s.category].name}`.toLowerCase().includes("dental")).length;
      assert.equal(await chip("all"), expected);
      assert.ok(ms < 50, `a keystroke took ${ms.toFixed(1)} ms`);
      await type("");
      assert.equal(await chip("all"), signups.length);
    });

    await check("the profiles menu lists the sites the other profile has an account on", async () => {
      await choose("site-accounts", "has:b");
      assert.equal(await chip("all"), signups.filter((s) => other.accounts.includes(s.id)).length);
      await choose("site-accounts", "none:a");
      assert.equal(await chip("all"), signups.filter((s) => !records[s.id]?.account && !records[s.id]?.done).length);
      await choose("site-accounts", "all");
    });

    await check("each row marks which profiles have an account there", async () => {
      const both = signups.find((s) => records[s.id]?.account && other.accounts.includes(s.id) && s.category === "retail-apparel")!;
      const neither = signups.find((s) => !records[s.id] && !other.accounts.includes(s.id) && s.category === "retail-apparel")!;
      const marks = (id: string) => js<string[]>(`[...document.querySelectorAll("#site-${id} .mark")].map((m) => m.className + " " + m.textContent)`);
      await type(both.name);
      assert.deepEqual(await marks(both.id), ["mark on active ✓SS", "mark on ✓SSJ"]);
      await type(neither.name);
      assert.deepEqual(await marks(neither.id), ["mark active SS", "mark SSJ"]);
      await type("");
    });

    await check("a site left out for the profile in use shows as skipped, under its own chip, neither done nor needing it", async () => {
      const left = signups.filter((s) => records[s.id]?.skipped !== undefined);
      assert.ok(left.length > 0, "the fixture leaves some sites out");
      assert.equal(await chip("skipped"), left.length);
      assert.equal(await chip("done"), signups.filter((s) => records[s.id]?.account || (records[s.id]?.done && records[s.id]?.skipped === undefined)).length);
      assert.equal(await chip("needs"), signups.filter((s) => needsYou(records[s.id])).length);
      const one = left.find((s) => !other.accounts.includes(s.id))!;
      await type(one.name);
      assert.equal(await js(`document.querySelector("#site-${one.id} .pill").textContent`), "Skipped");
      assert.deepEqual(await js<string[]>(`[...document.querySelectorAll("#site-${one.id} .mark")].map((m) => m.className + " " + m.textContent)`), ["mark skipped active SS", "mark SSJ"]);
      await type("");
    });

    await check("a heading folds its category, and opens it again", async () => {
      await js(`document.querySelector('.site-group').click()`);
      let items = await rendered();
      assert.equal(items[0]!.key, "group:retail-apparel");
      assert.equal(items[1]!.key, "group:retail-beauty");
      assert.equal(await js(`document.querySelector('.site-group').getAttribute("aria-expanded")`), "false");
      await js(`document.querySelector('.site-group').click()`);
      items = await rendered();
      assert.ok(items[1]!.key.startsWith("site:"));
    });

    await check("the keyboard moves through the list, keeping the focused row made as it scrolls", async () => {
      await js(`document.getElementById("site-filter").focus()`);
      await press("ArrowDown");
      await js(frame);
      assert.equal(await focused(), "group:retail-apparel");
      await press("ArrowDown");
      await js(frame);
      const first = await focused();
      assert.ok(first?.startsWith("site:"), String(first));
      await press("End");
      await js(frame);
      const last = signups.filter((s) => s.category === "services").at(-1)!;
      assert.equal(await focused(), `site:${last.id}`);
      assert.ok((await rendered()).length < 60);
      await press("Home");
      await js(frame);
      assert.equal(await focused(), "group:retail-apparel");
      await press("ArrowDown");
      await press("Enter");
      await js(frame);
      assert.deepEqual(await js(`window.testHooks.ran()`), [first!.slice("site:".length)]);
    });

    await check("a run waiting on the user opens its folded category and shows its row's controls", async () => {
      const site = signups.filter((s) => s.category === "pets")[2]!;
      // Every category folded, Pets among them.
      await js(`(() => { for (let i = 0; i < 40; i++) document.querySelector('.site-group[aria-expanded="true"]')?.click(); })()`);
      assert.equal(await js(`[...document.querySelectorAll(".site-group")].find((g) => g.textContent.startsWith("Pets")).getAttribute("aria-expanded")`), "false");
      await js(`window.testHooks.emit("status", { siteId: ${JSON.stringify(site.id)}, state: "needs-user", message: "It needs the code the site emailed you." }); ${frame}`);
      const row = await js<{ height: number; waiting: boolean; actions: boolean } | null>(`(() => { const li = document.getElementById("site-${site.id}"); return li && { height: li.offsetHeight, waiting: li.classList.contains("waiting"), actions: !li.querySelector(".site-actions").hidden }; })()`);
      assert.deepEqual(row, { height: 92, waiting: true, actions: true });
      assert.equal(await js(`[...document.querySelectorAll(".site-group")].find((g) => g.textContent.startsWith("Pets")).getAttribute("aria-expanded")`), "true");
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  for (const [name, error] of results) console.log(`${error ? "FAIL" : "PASS"} ${name}${error ? `\n  ${error}` : ""}`);
  app.exit(results.some(([, e]) => e) ? 1 : 0);
});
