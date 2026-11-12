// The sidebar's site list at scale, inside Electron: the real renderer, built here, over 1500
// made-up sites (fixtureSites) and two profiles, its api answered by test/siteListApi.ts. Its
// categories and menus, search, folding, the keyboard, a run waiting on the user, each profile's
// marks, how few rows it makes, and how fast it filters; the Simple sign-ups tab and Overview
// card; a search that matches nothing; the owner's Admin view; the update banner over it all; done
// sites left out until Show finished, the category and New chips, the first-run guide's test run,
// a YOLO run's progress header, and Report a problem.
import { app, BrowserWindow } from "electron";
import { build } from "esbuild";
import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
/** Where the list stands each site, as the sidebar's standingOf does: done (an account, or done and not left out). */
const isDone = (id: string) => !!records[id]?.account || (!!records[id]?.done && records[id]?.skipped === undefined);
// Its own local storage, which keeps the sites seen and the first-run guide: never another run's.
const userData = mkdtempSync(path.join(tmpdir(), "prequal-site-list-data-"));
app.setPath("userData", userData);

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
    const chip = (name: string) => js<number>(`Number(document.querySelector('#chips [data-chip="${name}"] .chip-count').textContent.replace(/\\D/g, ""))`);
    const type = (text: string) => js<number>(`(() => { const f = document.getElementById("site-filter"); const t = performance.now(); f.value = ${JSON.stringify(text)}; f.dispatchEvent(new Event("input")); return performance.now() - t; })()`);
    const choose = (id: string, value: string) => js(`(() => { const s = document.getElementById("${id}"); s.value = ${JSON.stringify(value)}; s.dispatchEvent(new Event("change")); })()`);
    const focused = () => js<string | undefined>(`document.activeElement?.closest("[data-key]")?.dataset.key`);
    const press = (key: string) => js(`document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true }))`);

    await check("lists the sign-ups under a heading per category, making only the rows in view", async () => {
      const items = await rendered();
      assert.equal(await chip("all"), signups.length);
      assert.ok(items.length < 60, `${items.length} rows made for ${signups.length} sites`);
      assert.equal(items[0]!.key, "group:retail-apparel");
      // Done sites are left out until Show finished: the heading counts those listed, and says how many done it hides.
      const apparel = signups.filter((s) => s.category === "retail-apparel");
      const done = apparel.filter((s) => isDone(s.id)).length;
      assert.equal(items[0]!.text, `${CATEGORIES["retail-apparel"].name}${apparel.length - done}${done} done, hidden`);
    });

    await check("the category menu counts each category, and choosing one lists only it, without headings", async () => {
      const dental = signups.filter((s) => s.category === "dental").length;
      const options = await js<string[]>(`[...document.querySelectorAll("#site-category option")].map((o) => o.textContent)`);
      assert.ok(options.includes(`Dental (${dental})`), options.join(", "));
      assert.ok(options.includes(`All Health (${signups.filter((s) => CATEGORIES[s.category].group === "Health").length})`));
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
      const last = signups.filter((s) => s.category === "services" && !isDone(s.id)).at(-1)!;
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
      // Only the rows in view are made: folding the headings in view, then scrolling on to the next ones.
      for (let i = 0; i < 80; i++) {
        const more = await js<boolean>(`(() => { const open = document.querySelector('.site-group[aria-expanded="true"]'); if (open) { open.click(); return true; } const s = document.getElementById("sites-scroll"); const end = s.scrollTop + s.clientHeight >= s.scrollHeight - 1; s.scrollTop += s.clientHeight; return !end; })()`);
        if (!more) break;
        await js(frame);
      }
      // Pets is among the last headings.
      await js(`document.getElementById("sites-scroll").scrollTop = 1e6; ${frame}`);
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
      assert.deepEqual(tab, { hidden: false, text: `Simple${simple.length}`, label: `Simple sign-ups, ${simple.length.toLocaleString("en-US")} sites` });
      await js(`document.getElementById("tab-simple").click(); ${frame}`);
      assert.equal(await js(`document.getElementById("tab-simple").getAttribute("aria-selected")`), "true");
      assert.equal(await chip("all"), simple.length);
      assert.equal(await chip("needs"), simple.filter((s) => needsYou(records[s.id])).length);
      const shown = (await rendered()).filter((i) => i.key.startsWith("site:")).map((i) => i.key.slice("site:".length));
      assert.ok(shown.length > 0 && shown.every((id) => simple.some((s) => s.id === id)), "only simple sign-ups are listed");
      // Its confirmation plans the section shown and Everything, to pick between.
      const before = (await js<string[]>(`window.testHooks.planned()`)).length;
      await js(`document.getElementById("yolo").click()`);
      for (let waited = 0; (await js<string[]>(`window.testHooks.planned()`)).length < before + 2; waited += 50) {
        if (waited > 5000) throw new Error("YOLO planned no run of the simple sign-ups");
        await new Promise((r) => setTimeout(r, 50));
      }
      assert.deepEqual((await js<string[]>(`window.testHooks.planned()`)).slice(before), ["simple", "everything"]);
      await js(`document.getElementById("yolo-cancel").click(); document.getElementById("tab-signup").click(); ${frame}`);
      assert.equal(await chip("all"), signups.length, "they are under Sign-ups too");
    });

    await check("the overview has a Simple sign-ups card, with its count and a YOLO run of only them", async () => {
      const simple = signups.filter((s) => s.simple);
      const card = `[...document.querySelectorAll(".ov-section")].find((c) => c.querySelector("h2")?.textContent === "Simple sign-ups")`;
      const seen = await js<{ titles: string[]; total: string; hero: string; note: string } | null>(`(() => { const c = ${card}; return c && { titles: [...document.querySelectorAll(".ov-sections > .ov-section h2")].map((h) => h.textContent), total: c.querySelector(".ov-total").textContent, hero: c.querySelector(".ov-hero").textContent, note: c.querySelector(".ov-note").textContent }; })()`);
      assert.ok(seen, "the overview shows the card");
      assert.deepEqual(seen.titles, ["Prequalification", "Sign-ups", "Simple sign-ups"]);
      assert.equal(seen.total, `${simple.length.toLocaleString("en-US")} sites`);
      assert.equal(seen.hero, `${simple.filter((s) => records[s.id]?.account || records[s.id]?.done).length} of ${simple.length.toLocaleString("en-US")} done`);
      assert.match(seen.note, /no SSN or other ID, and need no code or link from your email/);
      const before = (await js<string[]>(`window.testHooks.planned()`)).length;
      await js(`${card}.querySelector(".ov-actions .yolo").click()`);
      for (let waited = 0; (await js<string[]>(`window.testHooks.planned()`)).length < before + 2; waited += 50) {
        if (waited > 5000) throw new Error("The card's YOLO planned no run");
        await new Promise((r) => setTimeout(r, 50));
      }
      assert.deepEqual((await js<string[]>(`window.testHooks.planned()`)).slice(before), ["simple", "everything"]);
      assert.equal(await js(`document.getElementById("tab-simple").getAttribute("aria-selected")`), "true");
      await js(`document.getElementById("yolo-cancel").click(); document.getElementById("tab-signup").click(); ${frame}`);
    });

    await check("in a window of the app's least height, the YOLO confirmation stays inside the Sites card: what it runs scrolls, and Sites at once, Cancel and Start stay in sight and uncovered", async () => {
      const resized = async (height: number) => {
        win.setContentSize(1000, height);
        for (let waited = 0; (await js<number>(`innerHeight`)) !== height; waited += 50) {
          if (waited > 5000) throw new Error(`The window stayed ${await js<number>(`innerHeight`)}px tall, not ${height}px`);
          await new Promise((r) => setTimeout(r, 50));
        }
      };
      // The app's window is at least 640px tall (main.ts minHeight).
      await resized(640);
      await js(`window.testHooks.yoloPlan(14, 3)`);
      await js(`document.getElementById("yolo").click()`);
      for (let waited = 0; await js<boolean>(`document.getElementById("yolo-confirm").hidden || !document.getElementById("yolo-go").textContent.includes("14")`); waited += 50) {
        if (waited > 5000) throw new Error("YOLO showed no confirmation of its 14 sites");
        await new Promise((r) => setTimeout(r, 50));
      }
      await js(frame);
      const seen = await js<{ controls: Record<string, string>; card: number; confirm: number; scrolls: boolean; room: number }>(`(() => {
        // In the window, and the topmost thing at its middle: nothing laid over it.
        const shown = (id) => {
          const el = document.getElementById(id);
          const box = el.getBoundingClientRect();
          const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
          return box.height > 0 && box.top >= 0 && box.bottom <= innerHeight && el.contains(top) ? "shown" : \`at \${Math.round(box.top)}-\${Math.round(box.bottom)} of \${innerHeight}, under \${top?.id || top?.className}\`;
        };
        const body = document.querySelector("#yolo-confirm .yolo-confirm-body");
        return {
          controls: { start: shown("yolo-go"), cancel: shown("yolo-cancel"), parallel: shown("yolo-parallel") },
          card: Math.round(document.getElementById("sites-card").getBoundingClientRect().bottom),
          confirm: Math.round(document.getElementById("yolo-confirm").getBoundingClientRect().bottom),
          scrolls: body.scrollHeight > body.clientHeight,
          room: body.clientHeight,
        };
      })()`);
      assert.deepEqual(seen.controls, { start: "shown", cancel: "shown", parallel: "shown" });
      assert.ok(seen.confirm <= seen.card, `the confirmation ends at ${seen.confirm}px, past the card's ${seen.card}px`);
      assert.ok(seen.scrolls, "what the run does scrolls inside the confirmation");
      assert.ok(seen.room >= 60, `what the run does has ${seen.room}px to show in`);
      await js(`document.getElementById("yolo-cancel").click()`);
      await js(`window.testHooks.yoloPlan(0, 0)`);
      await resized(900);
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
      // Two profiles here: a tester's two people are taken (or one an override set on a plan); three, or every plan's any number, aren't.
      assert.deepEqual(await seen({ max: 2, tester: true }), { disabled: [true, true], note: "Your tester access covers 2 people, and both are in use." });
      assert.deepEqual(await seen({ max: 1, tester: false }), { disabled: [true, true], note: "Your plan covers 1 person, and it is in use." });
      assert.deepEqual(await seen({ max: 3, tester: true }), { disabled: [false, false], note: null });
      assert.deepEqual(await seen({ max: null, tester: false }), { disabled: [false, false], note: null });
      await js(`document.getElementById("profile-switch").click(); ${frame}`);
    });

    await check("the owner's Admin button opens the Admin view in the overview's place on its Overview, the Testers panel listing them; any other account has neither", async () => {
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
      // The view opens on its Overview, figures asked of the backend as it does.
      assert.deepEqual([(await seen()).nav, await js(`!document.getElementById("overview-card").hidden`)], ["Overview", true]);
      await js(`document.querySelector('.admin-nav-item[data-panel="testers"]').click(); ${frame}`);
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

    await check("done sites are left out of All until Show finished; a search and the Done chip list them anyway", async () => {
      // One category, so no headings: the rows made are the first of those listed.
      const ofCategory = signups.filter((s) => s.category === "dental");
      const done = ofCategory.filter((s) => isDone(s.id));
      assert.ok(done.length > 0, "the fixture has done dental sites");
      await choose("site-category", "dental");
      const listed = async () => (await rendered()).map((i) => i.key.slice("site:".length));
      // The rows made (those in view), each one listed, and done ones among them only where shown.
      const starts = async (expected: string[], withDone: boolean) => {
        const got = await listed();
        assert.ok(got.length > 3, `${got.length} rows made`);
        assert.ok(got.every((id) => expected.includes(id)), "only the sites listed");
        assert.equal(got.some((id) => isDone(id)), withDone);
      };
      await starts(ofCategory.filter((s) => !isDone(s.id)).map((s) => s.id), false);
      assert.equal(await chip("all"), ofCategory.length, "All still counts them");
      assert.equal(await js(`document.getElementById("show-finished-label").textContent`), `Show finished (${done.length})`);
      await js(`document.getElementById("show-finished").click(); ${frame}`);
      await starts(ofCategory.map((s) => s.id), true);
      await js(`document.getElementById("show-finished").click(); document.querySelector('#chips [data-chip="done"]').click(); ${frame}`);
      await starts(done.map((s) => s.id), true);
      assert.equal(await js(`document.getElementById("show-finished-row").hidden`), true, "no toggle where a chip already says");
      await js(`document.querySelector('#chips [data-chip="all"]').click(); ${frame}`);
      await type(done[0]!.name);
      assert.ok((await listed()).includes(done[0]!.id), "a search finds a done site");
      await type("");
      await choose("site-category", "all");
    });

    await check("a category group's chip shows only its sites, and picked again shows all", async () => {
      const health = signups.filter((s) => CATEGORIES[s.category].group === "Health");
      const groups = await js<string[]>(`[...document.querySelectorAll("#category-chips .quick-chip")].map((b) => b.dataset.quick)`);
      assert.deepEqual(groups, [...new Set(signups.map((s) => CATEGORIES[s.category].group))].sort((a, b) => groups.indexOf(`group:${a}`) - groups.indexOf(`group:${b}`)).map((g) => `group:${g}`));
      assert.equal(groups[0], "group:Retail");
      await js(`document.querySelector('#category-chips [data-quick="group:Health"]').click(); ${frame}`);
      assert.equal(await chip("all"), health.length);
      assert.equal(await js(`document.getElementById("site-category").value`), "group:Health");
      assert.equal(await js(`document.querySelector('#category-chips [data-quick="group:Health"]').getAttribute("aria-pressed")`), "true");
      await js(`document.querySelector('#category-chips [data-quick="group:Health"]').click(); ${frame}`);
      assert.equal(await chip("all"), signups.length);
      // Pets is one category: its chip picks it, and the menu shows it.
      await js(`document.querySelector('#category-chips [data-quick="group:Pets"]').click(); ${frame}`);
      assert.equal(await js(`document.getElementById("site-category").value`), "pets");
      await js(`document.querySelector('#category-chips [data-quick="group:Pets"]').click(); ${frame}`);
    });

    await check("sites added since the last visit are badged New, with a chip listing only them", async () => {
      assert.equal(await js(`document.querySelector('#category-chips [data-quick="new"]')`), null, "nothing is new at the first visit");
      const fresh = signups.filter((s) => !isDone(s.id)).slice(3, 5);
      await js(`(() => { const seen = JSON.parse(localStorage.getItem("oneprofile.seenSites")); localStorage.setItem("oneprofile.seenSites", JSON.stringify(seen.filter((id) => !${JSON.stringify(fresh.map((s) => s.id))}.includes(id)))); window.testHooks.emit("sites", { source: "bundled", state: "ready", message: null }); })()`);
      for (let waited = 0; !(await js<boolean>(`!!document.querySelector('#category-chips [data-quick="new"]')`)); waited += 50) {
        if (waited > 5000) throw new Error("No New chip");
        await new Promise((r) => setTimeout(r, 50));
      }
      await js(`document.querySelector('#category-chips [data-quick="new"]').click(); ${frame}`);
      assert.equal(await chip("all"), fresh.length);
      await js(`document.querySelector('#category-chips [data-quick="new"]').click(); ${frame}`);
      for (const site of fresh) {
        await type(site.name);
        assert.equal(await js(`!document.querySelector("#site-${site.id} .new-badge").hidden`), true);
      }
      await type(signups.find((s) => !fresh.includes(s))!.name);
      assert.equal(await js(`document.querySelector("#sites .site .new-badge").hidden`), true);
      await type("");
      assert.equal(await chip("all"), signups.length);
      // Seen now: the next visit badges none of them.
      assert.equal(await js(`JSON.parse(localStorage.getItem("oneprofile.seenSites")).length`), sites.length);
    });

    await check("the first-run guide's test run: the sidebar asks for one, it records nothing, and the step says how it went", async () => {
      await js(`document.getElementById("tab-prequal").click(); ${frame}`);
      const guide = () => js<{ count: string; texts: string[] } | null>(`(() => { const g = document.querySelector(".ov-guide"); return g && { count: g.querySelector(".ov-total").textContent, texts: [...g.querySelectorAll(".fr-text")].map((p) => p.textContent) }; })()`);
      assert.equal((await guide())?.count, "1 of 3 done", "the profile is saved");
      const offered = await js<string>(`document.querySelector('[data-focus="guide:test"]').textContent`);
      await js(`document.querySelector('[data-focus="guide:test"]').click()`);
      const id = (await js<string[]>(`window.testHooks.ran()`)).at(-1)!;
      assert.match(id, /^test:/);
      const site = sites.find((s) => `test:${s.id}` === id)!;
      assert.ok(site.simple, "a simple sign-up is offered first");
      assert.equal(offered, `Test run · ${site.name.split(", ")[0]}`);
      const status = (state: string, message: string) => js(`window.testHooks.emit("status", ${JSON.stringify({ siteId: site.id, state, message, test: true })}); ${frame}`);
      await status("running", "Page 1: 6 fields filled");
      assert.match((await guide())!.texts[2]!, new RegExp(`^Testing ${site.name}`));
      await status("ready-to-submit", "Sign-up form filled; this test run stopped on the create button.");
      assert.deepEqual(await guide(), { count: "2 of 3 done", texts: [(await guide())!.texts[0]!, (await guide())!.texts[1]!, `${site.name}: Sign-up form filled; this test run stopped on the create button.`] });
      await js(`document.getElementById("tab-signup").click(); ${frame}`);
      await type(site.name);
      assert.notEqual(await js(`document.querySelector("#site-${site.id} .pill").textContent`), "Ready to submit", "the row stands as its last real run left it");
      await type("");
      await js(`document.querySelector('[data-focus="guide:hide"]').click(); ${frame}`);
      assert.equal(await guide(), null);
      assert.equal(await js(`JSON.parse(localStorage.getItem("oneprofile.firstRun")).dismissed`), true);
    });

    await check("a YOLO run going on shows its progress, the same in every tab: done of all, its pace, time left and each running site's step", async () => {
      const now = Date.now();
      const at = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
      const list = signups.slice(0, 30);
      const run = {
        kind: "signup", test: false, startedAt: at(12), stopping: false, parallel: 2,
        sites: list.map((s, i) => ({
          id: s.id, name: s.name, reason: "",
          state: i < 8 ? (i === 3 ? "needs-user" : i === 5 ? "failed" : "done") : i < 10 ? "running" : "queued",
          ...(i < 10 ? { startedAt: at(11 - i) } : {}),
          ...(i < 8 ? { endedAt: at(10.5 - i) } : {}),
        })),
      };
      await js(`document.getElementById("tab-signup").click(); window.testHooks.emit("yolo", ${JSON.stringify(run)}); window.testHooks.emit("status", ${JSON.stringify({ siteId: list[8]!.id, state: "running", message: "Page 2: 7 fields filled" })}); ${frame}`);
      const header = () => js<{ hidden: boolean; text: string; steps: string[] }>(`(() => { const p = document.getElementById("yolo-progress"); return { hidden: p.hidden, text: p.querySelector(".yp-head").textContent + " | " + p.querySelector(".yp-counts").textContent, steps: [...p.querySelectorAll(".yp-site")].map((s) => s.textContent) }; })()`);
      const seen = await header();
      // 7 ended in the last 10 minutes: 0.7 a minute, 22 left.
      assert.deepEqual(seen, { hidden: false, text: "8 of 30 sitesabout 31 min left | 1 site every 1.4 min · 1 needs you · 1 failed", steps: [`${list[8]!.name}Page 2: 7 fields filled`, `${list[9]!.name}Starting`] });
      await js(`document.getElementById("tab-prequal").click(); ${frame}`);
      assert.deepEqual(await header(), seen, "another tab shows the same run");
      await js(`window.testHooks.emit("yolo", ${JSON.stringify({ ...run, endedAt: at(0) })}); window.testHooks.emit("status", ${JSON.stringify({ siteId: list[8]!.id, state: "cancelled", message: "Stopped" })}); ${frame}`);
      assert.equal((await header()).hidden, true, "an ended run has no progress header");
    });

    await check("the health check is out of sight: a customer's sidebar never shows it, the owner's and testers' by its shortcut alone", async () => {
      const shortcut = `document.dispatchEvent(new KeyboardEvent("keydown", { key: "H", shiftKey: true, metaKey: navigator.userAgent.includes("Mac"), ctrlKey: !navigator.userAgent.includes("Mac"), bubbles: true, cancelable: true })); ${frame}`;
      const shown = () => js<boolean>(`!document.getElementById("health-card").hidden`);
      const said = () => js<boolean>(`/health check/i.test(document.querySelector(".sidebar").innerText + document.getElementById("overview").innerText)`);
      // A customer's: due, and never run, as a new account's would be.
      await js(`window.testHooks.emit("health", { offered: false, check: null, lastFull: null, due: true }); ${frame}`);
      assert.equal(await shown(), false);
      assert.equal(await said(), false, "no word of it on the sidebar or the overview");
      await js(shortcut);
      assert.equal(await shown(), false, "the shortcut does nothing for a customer");
      // The owner's or a tester's: hidden still, until the shortcut, which hides it again.
      await js(`window.testHooks.emit("health", { offered: true, check: null, lastFull: null, due: true }); ${frame}`);
      assert.equal(await shown(), false);
      assert.equal(await js<boolean>(`/health check/i.test(document.getElementById("overview").innerText)`), false, "no reminder on the overview");
      await js(shortcut);
      assert.equal(await shown(), true);
      await js(shortcut);
      assert.equal(await shown(), false);
      // Shown, then the account is no longer offered it (a tester's grant ended): gone at once.
      await js(shortcut);
      await js(`window.testHooks.emit("health", { offered: false, check: null, lastFull: null, due: true }); ${frame}`);
      assert.equal(await shown(), false);
    });

    await check("Report a problem opens over the app, shows what is sent and the note as it goes, sends the report shown, and closes", async () => {
      const wait = async (what: string, ready: string) => {
        for (let waited = 0; !(await js<boolean>(ready)); waited += 50) {
          if (waited > 5000) throw new Error(`${what} never showed`);
          await new Promise((r) => setTimeout(r, 50));
        }
      };
      await js(`document.getElementById("report-open").click(); ${frame}`);
      await wait("what is sent", `!!document.querySelector("#report .report-log")`);
      assert.equal(await js(`document.getElementById("report").open && document.activeElement.name`), "report-note", "the dialog is open, the note to type first");
      assert.deepEqual(await js(`[...document.querySelectorAll("#report .report-facts dd")].map((d) => d.textContent)`), ["OneProfile 1.2.9 · dev · internal build", "macOS 15.6 · arm64", "Not signed in: sent with this computer's installation id"]);
      assert.match(await js<string>(`(() => { const d = document.querySelector("#report .report-log"); d.open = true; return d.querySelector("pre").textContent; })()`), /Update for version 1\.2\.9 is not available/);
      await js(`(() => { const n = document.querySelector("[name=report-note]"); n.value = "Sam Sample here: it froze, write to sam@example.com"; n.dispatchEvent(new Event("input")); })()`);
      await wait("the note as it goes", `!document.querySelector("#report .report-note-sent").hidden`);
      assert.equal(await js(`document.querySelector("#report .report-note-sent").textContent`), "Sent as: [profile] here: it froze, write to [email]");
      await js(`document.querySelector("#report button[type=submit]").click()`);
      await wait("the thanks", `!!document.querySelector("#report .report-thanks")`);
      assert.match(await js<string>(`document.querySelector("#report .report-thanks").textContent`), /reference is 3F2A9C1B/);
      const asked = await js<{ prepared: string[]; sent: string[]; shown: boolean[] }>(`window.testHooks.reports()`);
      assert.equal(asked.sent.length, 1);
      assert.equal(asked.sent[0], `p${asked.prepared.length}`, "the report sent is the last one shown");
      await js(`document.querySelector("#report .report-dialog .primary").click(); ${frame}`);
      assert.equal(await js(`document.getElementById("report").open`), false);
      assert.deepEqual((await js<{ shown: boolean[] }>(`window.testHooks.reports()`)).shown, [true, false], "the site panel is hidden while it shows, and back after");
      assert.equal(await js(`document.activeElement.id`), "report-open", "the keyboard goes back where it was");
    });

    await check("offers the other profile's answers to unanswered site questions, one by one or all at once, filled in only when taken", async () => {
      const q = (site: string, siteName: string, question: string, options: string[] = []) => ({ site, siteName, question, control: "choice", options, answer: "", at: "2026-10-17T20:00:00.000Z" });
      const questions = [q("nike-signup", "Nike", "Shopping Preference", ["Men's", "Women's"]), q("princess-signup", "Princess Cruises", "Have you cruised with us before?", ["Yes", "No"]), q("sixflags-signup", "Six Flags", "Select Home Park")];
      await js(`window.testHooks.offer(${JSON.stringify([
        { site: "nike-signup", question: "Shopping Preference", answer: "Men's", from: "Sam Sample" },
        { site: "princess-signup", question: "Have you cruised with us before?", answer: "No", from: "Sam Sample" },
      ])})`);
      const profileNow = await js<Record<string, unknown>>(`(async () => (await window.api.getProfile()))()`);
      await js(`window.testHooks.emit("profile", ${JSON.stringify({ ...profileNow, siteQuestions: questions })}); ${frame}`);
      await js(`document.getElementById("profile-questions").click(); ${frame}`);
      const offered = () => js<string[]>(`[...document.querySelectorAll(".site-question-offer, .site-question-use-all button")].map((b) => b.textContent)`);
      for (let waited = 0; !(await offered()).length; waited += 50) {
        if (waited > 5000) throw new Error("No answer was offered");
        await new Promise((r) => setTimeout(r, 50));
      }
      assert.deepEqual(await offered(), ["Use all 2 answers from Sam Sample", "Use the answer from Sam Sample", "Use the answer from Sam Sample"]);
      const values = () => js<string[]>(`[...document.querySelectorAll(".site-question select, .site-question input")].map((c) => c.value)`);
      assert.deepEqual(await values(), ["", "", ""], "nothing filled in before it is taken");
      await js(`document.getElementById("site-questions").scrollIntoView({ block: "start" }); ${frame}`);
      const shot = process.env.PQ_SHOTS;
      if (shot) writeFileSync(path.join(shot, "site-question-offers.png"), (await win.webContents.capturePage()).toPNG());
      // One taken: its box filled, its button gone, and Use all gone with one left.
      await js(`document.querySelector(".site-question-offer").click(); ${frame}`);
      assert.deepEqual(await values(), ["Men's", "", ""]);
      assert.deepEqual(await offered(), ["Use the answer from Sam Sample"]);
      await js(`document.querySelector(".site-question-offer").click(); ${frame}`);
      assert.deepEqual(await values(), ["Men's", "No", ""]);
      await js(`document.querySelector("#profile-form button[type=submit]").click()`);
      for (let waited = 0; !(await js<unknown[]>(`window.testHooks.savedProfiles()`)).length; waited += 50) {
        if (waited > 5000) throw new Error("The profile wasn't saved");
        await new Promise((r) => setTimeout(r, 50));
      }
      const saved = (await js<Array<{ siteAnswers: unknown[] }>>(`window.testHooks.savedProfiles()`)).at(-1)!;
      assert.deepEqual(saved.siteAnswers, [
        { site: "nike-signup", question: "Shopping Preference", answer: "Men's" },
        { site: "princess-signup", question: "Have you cruised with us before?", answer: "No" },
      ]);
      await js(`window.testHooks.offer([]); window.testHooks.emit("profile", ${JSON.stringify(profileNow)}); ${frame}`);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(userData, { recursive: true, force: true });
  }
  finish();
});
