// The sidebar's site list at scale, inside Electron: the real renderer, built here, over 1500
// made-up sites (fixtureSites) and two profiles, its api answered by test/siteListApi.ts. Its
// categories and menus, search, folding, the keyboard, a run waiting on the user, each profile's
// marks, how few rows it makes, and how fast it filters; the Simple sign-ups tab and Overview
// card; a search that matches nothing; the owner's Admin view; and the update banner over it all.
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
import { check, finish } from "./e2eChecks";

// Never in front of what the user is doing, nor in the Dock (background.ts).
keepInBackground();

const COUNT = 1500;
const { sites, records, other } = fixtureSites(COUNT);
const signups = sites.filter((s) => s.kind === "signup");
const root = path.resolve(__dirname, "..");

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
      // Once the run ends, the row stands where its last run left it again.
      await js(`window.testHooks.emit("status", { siteId: ${JSON.stringify(site.id)}, state: "cancelled", message: "Stopped." }); ${frame}`);
    });

    await check("the Simple sign-ups tab lists only the simple sign-ups, and its YOLO plans only them", async () => {
      const simple = signups.filter((s) => s.simple);
      assert.ok(simple.length > 0 && simple.length < signups.length, `${simple.length} of ${signups.length}`);
      const tab = await js<{ hidden: boolean; text: string; label: string | null }>(`(() => { const t = document.getElementById("tab-simple"); return { hidden: t.hidden, text: t.textContent, label: t.getAttribute("aria-label") }; })()`);
      assert.deepEqual(tab, { hidden: false, text: `Simple${simple.length}`, label: `Simple sign-ups, ${simple.length} sites` });
      await js(`document.getElementById("tab-simple").click(); ${frame}`);
      assert.equal(await js(`document.getElementById("tab-simple").getAttribute("aria-selected")`), "true");
      assert.equal(await chip("all"), simple.length);
      assert.equal(await chip("needs"), simple.filter((s) => needsYou(records[s.id])).length);
      const shown = (await rendered()).filter((i) => i.key.startsWith("site:")).map((i) => i.key.slice("site:".length));
      assert.ok(shown.length > 0 && shown.every((id) => simple.some((s) => s.id === id)), "only simple sign-ups are listed");
      await js(`document.getElementById("yolo").click()`);
      for (let waited = 0; (await js<string[]>(`window.testHooks.planned()`)).at(-1) !== "simple"; waited += 50) {
        if (waited > 5000) throw new Error("YOLO planned no run of the simple sign-ups");
        await new Promise((r) => setTimeout(r, 50));
      }
      await js(`document.getElementById("yolo-cancel").click(); document.getElementById("tab-signup").click(); ${frame}`);
      assert.equal(await chip("all"), signups.length, "they are under Sign-ups too");
    });

    await check("the overview has a Simple sign-ups card, with its count and a YOLO run of only them", async () => {
      const simple = signups.filter((s) => s.simple);
      const card = `[...document.querySelectorAll(".ov-section")].find((c) => c.querySelector("h2")?.textContent === "Simple sign-ups")`;
      const seen = await js<{ titles: string[]; total: string; hero: string; note: string } | null>(`(() => { const c = ${card}; return c && { titles: [...document.querySelectorAll(".ov-sections > .ov-section h2")].map((h) => h.textContent), total: c.querySelector(".ov-total").textContent, hero: c.querySelector(".ov-hero").textContent, note: c.querySelector(".ov-note").textContent }; })()`);
      assert.ok(seen, "the overview shows the card");
      assert.deepEqual(seen.titles, ["Prequalification", "Sign-ups", "Simple sign-ups"]);
      assert.equal(seen.total, `${simple.length} sites`);
      assert.equal(seen.hero, `${simple.filter((s) => records[s.id]?.account || records[s.id]?.done).length} of ${simple.length} done`);
      assert.match(seen.note, /no SSN or other ID, and need no code or link from your email/);
      const before = (await js<string[]>(`window.testHooks.planned()`)).length;
      await js(`${card}.querySelector(".ov-actions .yolo").click()`);
      for (let waited = 0; (await js<string[]>(`window.testHooks.planned()`)).length === before; waited += 50) {
        if (waited > 5000) throw new Error("The card's YOLO planned no run");
        await new Promise((r) => setTimeout(r, 50));
      }
      assert.equal((await js<string[]>(`window.testHooks.planned()`)).at(-1), "simple");
      assert.equal(await js(`document.getElementById("tab-simple").getAttribute("aria-selected")`), "true");
      await js(`document.getElementById("yolo-cancel").click(); document.getElementById("tab-signup").click(); ${frame}`);
    });

    await check("a search that matches nothing says so, and Show all sites clears every filter", async () => {
      await js(`document.querySelector('#chips [data-chip="failed"]').click()`);
      await type("zzzz");
      const empty = await js<{ hidden: boolean; text: string; link: string | undefined }>(`(() => { const e = document.getElementById("sites-empty"); return { hidden: e.hidden, text: e.querySelector("p").textContent, link: e.querySelector(".link")?.textContent }; })()`);
      assert.deepEqual(empty, { hidden: false, text: "No sites match “zzzz” with these filters.", link: "Show all sites" });
      await js(`document.querySelector("#sites-empty .link").click(); ${frame}`);
      assert.equal(await js(`document.getElementById("site-filter").value`), "");
      assert.equal(await js(`document.querySelector('#chips [data-chip="all"]').getAttribute("aria-pressed")`), "true");
      assert.equal(await chip("all"), signups.length);
      assert.equal(await js(`document.getElementById("sites-empty").hidden`), true);
    });

    await check("the profile menu's New blank profile and New copy wait at the plan's people, saying why; below it, or with no limit, they don't", async () => {
      const seen = (limit: object) => js<{ disabled: boolean[]; note: string | null }>(`(() => {
        window.testHooks.emit("profileLimit", ${JSON.stringify(limit)});
        const menu = document.getElementById("profile-menu");
        if (menu.hidden) document.getElementById("profile-switch").click();
        const items = [...menu.querySelectorAll(".menu-item")].filter((b) => /^New (blank profile|copy of)/.test(b.textContent));
        return { disabled: items.map((b) => b.disabled), note: menu.querySelector(".menu-note")?.textContent ?? null };
      })()`);
      // Two profiles here: the trial's one person and Pro's two are taken; three, or Run's any number, aren't.
      assert.deepEqual(await seen({ max: 1, trial: true, run: false }), { disabled: [true, true], note: "The free trial covers 1 person." });
      assert.deepEqual(await seen({ max: 2, trial: false, run: false }), { disabled: [true, true], note: "Your plan covers 2 people. Remove one, or switch to OneProfile Run for any number." });
      assert.deepEqual(await seen({ max: 3, trial: false, run: false }), { disabled: [false, false], note: null });
      assert.deepEqual(await seen({ max: null, trial: false, run: true }), { disabled: [false, false], note: null });
      await js(`document.getElementById("profile-switch").click(); ${frame}`);
    });

    await check("the owner's Admin button opens the Admin view in the overview's place, its Testers panel listing them; any other account has neither", async () => {
      const plan = (view: object) => js(`window.testHooks.emit("plan", ${JSON.stringify({ state: "OWNER", plan: null, role: "owner", testerEndsAt: null, allowed: true, reason: "owner", trialEndsAt: null, trialEnd: null, periodEnd: null, cancelAtPeriodEnd: false, graceEndsAt: null, ...view })}); ${frame}`);
      const seen = () => js<{ button: boolean; pressed: string | null; admin: boolean; overview: boolean; panel: boolean; nav: string; summary: string; rows: string[] }>(`(() => ({
        button: !document.getElementById("admin-open").hidden,
        pressed: document.getElementById("admin-open").getAttribute("aria-pressed"),
        admin: !document.getElementById("admin").hidden,
        overview: !document.getElementById("overview").hidden,
        panel: !document.getElementById("testers-card").hidden,
        nav: document.querySelector("#admin-nav [aria-current=page]")?.textContent ?? "",
        summary: document.getElementById("testers-summary").textContent,
        rows: [...document.querySelectorAll("#testers-card .tester")].map((r) => r.querySelector(".tester-email").textContent + " " + r.querySelector(".pill").textContent),
      }))()`);
      assert.equal((await seen()).button, false, "no Admin button without the owner's account");
      await plan({});
      assert.equal((await seen()).button, true);
      await js(`document.getElementById("admin-open").click(); ${frame}`);
      const day = new Date(Date.now() + 30 * 86_400_000).toISOString();
      await js(`window.testHooks.emit("testers", ${JSON.stringify({ state: "ready", problem: null, notice: null, testers: [
        { userId: "t1", email: "tess@example.com", state: "ACTIVE", signedIn: false, grantedAt: day, endsAt: day, cancelledAt: null },
        { userId: "t2", email: "mara@example.com", state: "CANCELLED", signedIn: true, grantedAt: day, endsAt: null, cancelledAt: day },
      ] })}); ${frame}`);
      assert.deepEqual(await seen(), { button: true, pressed: "true", admin: true, overview: false, panel: true, nav: "Testers1", summary: "1 with access · 1 ended", rows: ["tess@example.com Invited", "mara@example.com Cancelled"] });
      assert.equal(await js(`document.activeElement?.name`), "tester-email", "the keyboard is in the invite's email box");
      await js(`document.getElementById("admin-close").click(); ${frame}`);
      assert.deepEqual([(await seen()).admin, (await seen()).overview], [false, true]);
      await js(`document.getElementById("admin-open").click(); ${frame}`);
      // Another account's plan: the view closes and its button goes.
      await plan({ state: "TRIAL", plan: "pro", role: null, reason: "trial", trialEndsAt: Date.now() + 3_600_000 });
      const after = await seen();
      assert.deepEqual([after.button, after.admin, after.overview, after.rows], [false, false, true, []]);
    });

    await check("a new version shows at the top: Restart to update waits for a run, Download opens it, Later hides it", async () => {
      const banner = () => js<{ hidden: boolean; text: string; act: string; disabled: boolean; top: boolean }>(`(() => { const b = document.getElementById("update"); const act = b.querySelector(".update-act"); return { hidden: b.hidden, text: b.querySelector(".update-text").textContent, act: act.textContent, disabled: act.disabled, top: b.previousElementSibling.classList.contains("brand") }; })()`);
      const emit = (view: unknown) => js(`window.testHooks.emit("update", ${JSON.stringify(view)}); ${frame}`);
      assert.equal((await banner()).hidden, true, "nothing while up to date");
      await emit({ state: "downloading", version: "1.2.0" });
      assert.equal((await banner()).hidden, true, "nothing while it downloads");
      await emit({ state: "ready", version: "1.2.0", busy: true });
      assert.deepEqual(await banner(), { hidden: false, text: "OneProfile 1.2.0 is ready. It can restart to install it once the run going on ends.", act: "Restart to update", disabled: true, top: true });
      await emit({ state: "ready", version: "1.2.0", busy: false });
      assert.deepEqual(await banner(), { hidden: false, text: "OneProfile 1.2.0 is ready to install.", act: "Restart to update", disabled: false, top: true });
      await js(`document.querySelector("#update .update-act").click()`);
      await emit({ state: "available", version: "1.3.0", url: "https://d111111abcdef8.cloudfront.net/releases/OneProfile-1.3.0-mac-universal.dmg" });
      assert.deepEqual(await banner(), { hidden: false, text: "A new version is available: OneProfile 1.3.0.", act: "Download", disabled: false, top: true });
      await js(`document.querySelector("#update .update-act").click()`);
      assert.deepEqual(await js(`window.testHooks.updateActions()`), ["install", "download"]);
      await js(`document.querySelector("#update .update-later").click(); ${frame}`);
      assert.equal((await banner()).hidden, true, "Later hides it");
      await emit({ state: "available", version: "1.3.0", url: "https://d111111abcdef8.cloudfront.net/releases/OneProfile-1.3.0-mac-universal.dmg" });
      assert.equal((await banner()).hidden, true, "until a newer version");
      await emit({ state: "available", version: "1.4.0", url: "https://d111111abcdef8.cloudfront.net/releases/OneProfile-1.4.0-mac-universal.dmg" });
      assert.equal((await banner()).hidden, false);
      await emit({ state: "none" });
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  finish();
});
