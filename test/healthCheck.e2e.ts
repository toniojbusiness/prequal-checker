// Drives the health check's runner (src/main/healthRunner.ts) over local pages inside Electron:
// each outcome it tells apart, its limits on how many sites load at once, and Stop.
import { app } from "electron";
import assert from "node:assert/strict";
import { fillSteps } from "../src/main/adapters/stepFiller";
import type { Adapter, SignupAdapter } from "../src/main/adapters/types";
import type { QuotaState } from "../src/main/codeQuota";
import type { Fingerprint } from "../src/main/healthCheck";
import { runHealthCheck, type HealthDeps } from "../src/main/healthRunner";
import type { Platform } from "../src/main/platforms";
import { HEALTH_EMAIL, type HealthCheck, type HealthSite } from "../src/shared/types";
import { testProfile } from "./profile";
import { keepInBackground } from "../src/main/background";

// Never in front of what the user is doing, nor in the Dock (background.ts).
keepInBackground();

const page = (title: string, body: string) => "data:text/html," + encodeURIComponent(`<!doctype html><title>${title}</title>${body}`);

/** A create-account form: names, email, password and its button, with any `extra` fields. */
const form = (extra = "") => `
  <form onsubmit="return false">
    <label for="fn">First name</label><input id="fn" name="firstName" autocomplete="given-name">
    <label for="ln">Last name</label><input id="ln" name="lastName" autocomplete="family-name">
    <label for="em">Email</label><input id="em" type="email" name="email" autocomplete="email">
    <label for="pw">Password</label><input id="pw" type="password" name="password" autocomplete="new-password">
    ${extra}
    <button type="submit">Create account</button>
  </form>`;

/** An email page whose Continue swaps in `next`, as a code step does. */
const emailFirst = (next: string) => `
  <main id="root"><form onsubmit="return false">
    <label for="em">Email</label><input id="em" type="email" name="email" autocomplete="email">
    <button type="button" onclick='root.innerHTML = ${JSON.stringify(next)}'>Continue</button>
  </form></main>`;

/** Sites as the runner sees them; `fill` counts how many run at once. */
let running = 0;
let most = 0;
const loaded: string[] = [];
function site(id: string, startUrl: string, fill?: SignupAdapter["fill"]): Adapter {
  return {
    kind: "signup",
    id,
    name: id,
    startUrl,
    allowedDomains: ["example.com"],
    async fill(ctx) {
      loaded.push(id);
      running++;
      most = Math.max(most, running);
      try {
        await ctx.cdp.sleep(800);
        return await (fill ?? ((c) => fillSteps(c, { next: /^continue$/i, submit: /^create account$/i, signUp: true, maxSteps: 3 })))(ctx);
      } finally {
        running--;
      }
    },
  };
}

const SITES: Adapter[] = [
  site("create-signup", page("Join", form())),
  site("code-signup", page("Join", emailFirst(`<h1>Enter code</h1><p>We emailed you a 6-digit code.</p><label for="c">Code</label><input id="c" autocomplete="one-time-code">`))),
  site("texted-signup", page("Join", emailFirst(`<h1>Verify it's you</h1><p>We texted a code to your phone ending in 0100.</p><label for="c">Code</label><input id="c" autocomplete="one-time-code">`))),
  site("captcha-signup", page("Join", `${form()}<iframe src="about:blank#recaptcha" width="300" height="80"></iframe>`)),
  site("denied-signup", page("Access Denied", "<h1>Access Denied</h1><p>You don't have permission to access this page on this server.</p>")),
  site("changed-signup", page("Join", form(`<label for="ph">Phone number</label><input id="ph" type="tel" name="phone" autocomplete="tel">`))),
  site("broken-signup", page("Join", "<p>Welcome</p>"), async () => {
    throw new Error("Couldn't find the Create account button");
  }),
  site("shop-signup", page("Join", form())),
];

const shopify: Platform = { id: "shopify", name: "Shopify", shared: true };
const platformOf = (adapter: Adapter): Platform => (adapter.id === "shop-signup" ? shopify : { id: `own:${adapter.id}`, name: adapter.name, shared: false });

function newCheck(sites: Adapter[]): HealthCheck {
  return {
    startedAt: new Date().toISOString(), stopping: false, full: true, concurrency: 3,
    sites: sites.map((a) => ({ id: a.id, name: a.name, kind: "signup", state: "queued", reason: "" })),
  };
}

function deps(sites: Adapter[], over: Partial<HealthDeps> = {}): HealthDeps & { codes: string[]; published: number } {
  const codes: string[] = [];
  const made = {
    adapters: new Map(sites.map((a) => [a.id, a])),
    profile: { ...testProfile, email: HEALTH_EMAIL },
    allowed: () => true,
    platformOf,
    quota: (platform: Platform): QuotaState => (platform.id === "shopify" ? { open: false, until: Date.now() + 3_600_000, reason: "Shopify sends one address about 5 codes per 65 min, and this one has had 5, so its sites wait until 4:10 PM." } : { open: true }),
    recordCode: (_platform: Platform, id: string) => void codes.push(id),
    fingerprints: {} as Record<string, Fingerprint>,
    concurrency: 3,
    gapMs: 50,
    timeLimitMs: 30_000,
    publish: () => void made.published++,
    codes,
    published: 0,
    ...over,
  };
  return made;
}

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
  const byId = (c: HealthCheck) => Object.fromEntries(c.sites.map((s) => [s.id, s])) as Record<string, HealthSite>;
  let kept: Record<string, Fingerprint> = {};

  await check("tells each outcome apart: create button, code page, texted code, CAPTCHA, Access Denied, a broken flow, and a platform out of codes", async () => {
    const run = newCheck(SITES);
    const d = deps(SITES);
    kept = await runHealthCheck(run, d, new AbortController().signal);
    const sites = byId(run);
    const got = Object.fromEntries(Object.entries(sites).map(([id, s]) => [id, [s.state, s.outcome]]));
    assert.deepEqual(got, {
      "create-signup": ["checked", "passed"],
      "code-signup": ["checked", "passed"],
      "texted-signup": ["checked", "sms"],
      "captcha-signup": ["checked", "bot-check"],
      "denied-signup": ["checked", "bot-check"],
      "changed-signup": ["checked", "passed"],
      "broken-signup": ["checked", "unreached"],
      "shop-signup": ["checked", "skipped"],
    });
    assert.equal(sites["create-signup"]!.reason, "It filled up to its create button.");
    assert.equal(sites["code-signup"]!.reason, "It reached its emailed-code step.");
    assert.match(sites["captcha-signup"]!.reason, /CAPTCHA/);
    assert.equal(sites["denied-signup"]!.reason, "The site showed an Access Denied page.");
    assert.equal(sites["broken-signup"]!.reason, "It couldn't find the Create account button.");
    assert.match(sites["shop-signup"]!.reason, /^Shopify won't send the test address another code for now, so it goes first next time\.$/);
    // Each emailed-code page reached is a code asked of its platform, for the test address; a texted one isn't.
    assert.deepEqual(d.codes, ["code-signup"]);
    assert.ok(!loaded.includes("shop-signup"), "a platform out of codes never loads its site");
    assert.ok(most <= 3 && most >= 2, `ran ${most} at once`);
    assert.ok(kept["create-signup"]?.length, "a site that reached its step keeps its form for the next check");
    assert.equal(kept["broken-signup"], undefined);
    assert.ok(d.published > SITES.length);
  });

  await check("flags a form whose fields changed since the last check, though it still reached its step", async () => {
    const sites = SITES.filter((s) => s.id === "create-signup" || s.id === "changed-signup");
    // The last check saw changed-signup without its phone box: create-signup's form stands in.
    const baseline = { "create-signup": kept["create-signup"]!, "changed-signup": kept["create-signup"]! };
    const run = newCheck(sites);
    await runHealthCheck(run, deps(sites, { fingerprints: baseline }), new AbortController().signal);
    const got = byId(run);
    assert.equal(got["create-signup"]!.outcome, "passed");
    assert.equal(got["changed-signup"]!.outcome, "changed");
    assert.equal(got["changed-signup"]!.reason, `It filled up to its create button, and since the last check, "phone number" was added.`);
  });

  await check("stops a site at its time limit and goes on with the next", async () => {
    const hang = site("hang-signup", page("Join", form()), (ctx) => ctx.cdp.sleep(60_000).then(() => "final-step" as const));
    const sites = [hang, SITES[0]!];
    const run = newCheck(sites);
    await runHealthCheck(run, deps(sites, { timeLimitMs: 8000 }), new AbortController().signal);
    const got = byId(run);
    assert.deepEqual([got["hang-signup"]!.outcome, got["hang-signup"]!.reason], ["unreached", "It stopped at its 8 s time limit."]);
    assert.equal(got["create-signup"]!.outcome, "passed");
  });

  await check("Stop ends the sites running, leaves them and the rest unchecked, and starts no more", async () => {
    const slow = (id: string) => site(id, page("Join", form()), (ctx) => ctx.cdp.sleep(30_000).then(() => "final-step" as const));
    const sites = [slow("a-signup"), slow("b-signup"), slow("c-signup"), slow("d-signup")];
    const run = newCheck(sites);
    const stop = new AbortController();
    const before = loaded.length;
    setTimeout(() => stop.abort(), 1500);
    const started = Date.now();
    await runHealthCheck(run, deps(sites, { concurrency: 2 }), stop.signal);
    assert.ok(Date.now() - started < 10_000, "ended soon after Stop");
    assert.deepEqual(run.sites.map((s) => s.state), ["queued", "queued", "queued", "queued"]);
    assert.equal(loaded.length - before, 2, "only the first two had started");
  });

  await check("waits longer before the next site after a bot wall", async () => {
    const sites = [SITES.find((s) => s.id === "denied-signup")!, SITES[0]!];
    const run = newCheck(sites);
    const waits: string[] = [];
    const stop = new AbortController();
    await runHealthCheck(run, deps(sites, {
      concurrency: 1,
      publish: (c) => {
        if (c.waiting) {
          waits.push(c.waiting.reason);
          stop.abort();
        }
      },
    }), stop.signal);
    assert.deepEqual(waits, ["denied-signup showed a bot check, so the next site waits a while, in case sites are flagging this network."]);
    assert.equal(byId(run)["create-signup"]!.state, "queued", "the next site hadn't started a minute later");
  });

  for (const [name, error] of results) console.log(`${error ? "FAIL" : "PASS"} ${name}${error ? `\n  ${error}` : ""}`);
  app.exit(results.some(([, e]) => e) ? 1 : 0);
});
