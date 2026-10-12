// A YOLO run of several sites at once (src/main/yoloQueue.ts) in hidden windows (src/main/lanes.ts)
// inside Electron, over local pages: each site filled in its own window at the same time, in the
// profile's one browser storage, and each window kept to its own site's pages.
import { app, session } from "electron";
import assert from "node:assert/strict";
import { fillSteps } from "../src/main/adapters/stepFiller";
import type { Adapter, AdapterContext } from "../src/main/adapters/types";
import { Cdp } from "../src/main/cdp";
import { hiddenLane, type Lane } from "../src/main/lanes";
import { runQueue } from "../src/main/yoloQueue";
import type { YoloRun } from "../src/shared/types";
import { testProfile } from "./profile";
import { keepInBackground } from "../src/main/background";

// Never in front of what the user is doing, nor in the Dock (background.ts).
keepInBackground();

const page = (title: string, body: string) => "data:text/html," + encodeURIComponent(`<!doctype html><title>${title}</title>${body}`);

/** A create-account form whose fields and button come in a moment after the page, as a site's script draws them. */
const form = (title: string) => page(title, `
  <main id="root"></main>
  <script>setTimeout(() => { root.innerHTML = \`<form onsubmit="return false">
    <label for="fn">First name</label><input id="fn" name="firstName" autocomplete="given-name">
    <label for="ln">Last name</label><input id="ln" name="lastName" autocomplete="family-name">
    <label for="em">Email</label><input id="em" type="email" name="email" autocomplete="email">
    <label for="pw">Password</label><input id="pw" type="password" name="password" autocomplete="new-password">
    <button type="submit">Create account</button>
  </form>\`; }, 300);</script>`);

const PARTITION = "lanes-e2e";
const allowed = (_site: Pick<Adapter, "allowedDomains">, url: string) => url.startsWith("data:");

const results: Array<[string, string | null]> = [];
async function check(name: string, body: () => Promise<void>): Promise<void> {
  try {
    await body();
    results.push([name, null]);
  } catch (err) {
    results.push([name, err instanceof Error ? err.stack ?? err.message : String(err)]);
  }
}

app.on("window-all-closed", () => {});

app.whenReady().then(async () => {
  await check("fills four sites at once, each in its own hidden window of the profile's storage, and none another's page", async () => {
    const lanes = Array.from({ length: 4 }, () => hiddenLane({ partition: PARTITION, width: 1100, height: 800, allowed }));
    const sites: Adapter[] = ["alpha", "bravo", "charlie", "delta", "echo", "foxtrot"].map((id) => ({
      kind: "signup", id, name: id, startUrl: form(`${id} join`), allowedDomains: ["example.com"],
      fill: (ctx) => fillSteps(ctx, { next: /^continue$/i, submit: /^create account$/i, signUp: true, maxSteps: 2 }),
    }));
    const run: YoloRun = { kind: "signup", test: true, startedAt: new Date().toISOString(), stopping: false, sites: sites.map((a) => ({ id: a.id, name: a.name, state: "queued", reason: "" })) };
    let now = 0;
    let most = 0;
    const filled: Record<string, { title: string; first: string; email: string }> = {};
    try {
      assert.ok(lanes.every((l) => l.contents.session === session.fromPartition(PARTITION)), "every lane is in the profile's browser storage");
      const started = Date.now();
      await runQueue<Lane>(run, {
        adapter: (id) => sites.find((s) => s.id === id)!,
        platformOf: (a) => ({ id: `own:${a.id}`, name: a.name, shared: false }),
        quota: () => ({ open: true }),
        lanes,
        gapMs: 0,
        spacingMs: 50,
        publish: () => {},
        runSite: async (adapter, lane) => {
          most = Math.max(most, ++now);
          try {
            lane.open(adapter);
            const cdp = new Cdp(lane.contents, new AbortController().signal);
            cdp.attach();
            const ctx: AdapterContext = { cdp, profile: testProfile, allowSubmit: false, log: () => {}, handOff: async (reason) => { throw new Error(`Handed off: ${reason}`); } };
            await cdp.goto(adapter.startUrl);
            const outcome = await adapter.fill(ctx);
            filled[adapter.id] = await cdp.evaluate(`({ title: document.title, first: fn.value, email: em.value })`);
            cdp.detach();
            return { state: outcome === "final-step" ? "done" : "failed", reason: outcome };
          } finally {
            now--;
          }
        },
      });
      assert.equal(most, 4, "four ran at once");
      assert.deepEqual(run.sites.map((s) => [s.id, s.state, s.reason]), sites.map((a) => [a.id, "done", "final-step"]));
      for (const a of sites) assert.deepEqual(filled[a.id], { title: `${a.id} join`, first: testProfile.firstName, email: testProfile.email }, `${a.id}'s own page, filled`);
      assert.ok(Date.now() - started < 30_000);
    } finally {
      for (const lane of lanes) lane.close();
    }
  });

  await check("keeps a hidden window to its site's pages: a page's own navigation elsewhere is blocked", async () => {
    const lane = hiddenLane({ partition: PARTITION, width: 800, height: 600, allowed });
    try {
      lane.open({ allowedDomains: ["example.com"] });
      await lane.contents.loadURL(page("home", `<a id="away" href="https://elsewhere.invalid/">away</a>`));
      await lane.contents.executeJavaScript(`location.href = document.getElementById("away").href`);
      await new Promise((resolve) => setTimeout(resolve, 500));
      assert.equal(await lane.contents.executeJavaScript("document.title"), "home");
    } finally {
      lane.close();
    }
  });

  for (const [name, error] of results) console.log(`${error ? "FAIL" : "PASS"} ${name}${error ? `\n  ${error}` : ""}`);
  app.exit(results.some(([, e]) => e) ? 1 : 0);
});
