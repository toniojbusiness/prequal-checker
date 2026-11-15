// Drives the health check's runner (src/main/healthRunner.ts) over local pages inside Electron:
// each outcome it tells apart, its limits on how many sites load at once, and Stop.
import { app } from "electron";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { fillSteps } from "../src/main/adapters/stepFiller";
import type { Adapter, AdapterContext, SignupAdapter } from "../src/main/adapters/types";
import type { QuotaState } from "../src/main/codeQuota";
import { healthProfile, type Fingerprint } from "../src/main/healthCheck";
import { runHealthCheck, type HealthDeps } from "../src/main/healthRunner";
import type { Platform } from "../src/main/platforms";
import { RequestFilter } from "../src/main/requestFilter";
import type { HealthCheck, HealthSite } from "../src/shared/types";
import { testProfile } from "./profile";
import { keepInBackground } from "../src/main/background";
import { check, finish } from "./e2eChecks";

/** The owner's test address, as an internal build has it (scripts/catalog.mjs). */
const HEALTH_EMAIL = "test_app_cp123@gmail.com";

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

app.on("window-all-closed", () => {});

// Every session's requests go through the app's filter, as main.ts has them (session-created).
const filter = new RequestFilter({ blockedHosts: [], firstPartyOnly: false });
app.on("session-created", (session) => filter.watch(session));

app.whenReady().then(async () => {
  const byId = (c: HealthCheck) => Object.fromEntries(c.sites.map((s) => [s.id, s])) as Record<string, HealthSite>;
  let kept: Record<string, Fingerprint> = {};

  // Eight sites, three at a time: over two minutes.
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
  }, 300_000);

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

  await check("counts a bot manager's empty error page as a block page, not a page that never loaded (People Inc.'s empty 405)", async () => {
    const server = createServer((req, res) => {
      if (req.url === "/walled") return res.writeHead(405).end();
      res.writeHead(404, { "content-type": "text/html" }).end("<!doctype html><title>Not found</title><h1>Not found</h1><p>No such page here.</p>");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const waitForForm = async (ctx: AdapterContext) => {
        await ctx.cdp.waitFor("input", 3000);
        return "submitted" as const;
      };
      const sites = [site("walled-signup", `${base}/walled`, waitForForm), site("missing-signup", `${base}/missing`, waitForForm)];
      const run = newCheck(sites);
      await runHealthCheck(run, deps(sites, { concurrency: 1 }), new AbortController().signal);
      const got = byId(run);
      assert.deepEqual([got["walled-signup"]!.outcome, got["walled-signup"]!.reason], ["bot-check", "The site showed an Access Denied page."]);
      // An error page that says something is the site's own: not a wall.
      assert.notEqual(got["missing-signup"]!.outcome, "bot-check");
    } finally {
      server.close();
    }
  }, 120_000);

  // A customer's build has no test address: its check fills in the customer's own profile, and
  // no request carries its email, phone or SSN, so no site is asked for a code.
  await check("a customer's check fills in the customer's own details, never sends them, and so never reaches a code request", async () => {
    const requests: string[] = [];
    const server = createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        requests.push(`${req.method} ${req.url} ${body}`);
        const html = (b: string) => res.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><title>Join</title>${b}`);
        if (req.url === "/lookup") return html(`<main id="root"><form onsubmit="return false">
          <label for="em">Email</label><input id="em" type="email" name="email" autocomplete="email">
          <button type="button" onclick="fetch('/send-code', { method: 'POST', body: JSON.stringify({ email: em.value }) }).then(() => { root.innerHTML = '<h1>Enter code</h1><p>We emailed you a 6-digit code.</p><input autocomplete=one-time-code>'; })">Continue</button>
        </form></main>`);
        if (req.url === "/address-bar") return html(`<form onsubmit="return false">
          <label for="em">Email</label><input id="em" type="email" name="email" autocomplete="email">
          <button type="button" onclick="location.href = '/code?email=' + encodeURIComponent(em.value)">Continue</button>
        </form>`);
        if (req.url === "/beacon") return html(form(`<label for="ph">Phone number</label><input id="ph" type="tel" name="phone" autocomplete="tel"
          oninput="navigator.sendBeacon('/track', new Blob(['phone=' + this.value.replace(/(\\d{3})(\\d{3})(\\d{4})/, '($1) $2-$3')]))">`));
        if (req.url === "/create") return html(form());
        res.writeHead(200, { "content-type": "text/html" }).end("<h1>Enter code</h1><p>We emailed you a 6-digit code.</p>");
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const sites = [site("lookup-signup", `${base}/lookup`), site("address-bar-signup", `${base}/address-bar`), site("beacon-signup", `${base}/beacon`), site("create-form-signup", `${base}/create`)];
      const customer = { ...testProfile, email: "dana.customer@example.com" };
      // The customer's build: no test address (buildMode.ts's HEALTH_EMAIL is null there).
      const { profile, withheld } = healthProfile(customer, null);
      assert.equal(profile.email, customer.email);
      const held: string[] = [];
      const run = newCheck(sites);
      const d = deps(sites, {
        profile,
        withhold: (session, onHeld) => filter.withhold(session, withheld, (url) => {
          held.push(url);
          onHeld(url);
        }),
      });
      await runHealthCheck(run, d, new AbortController().signal);
      const got = byId(run);
      assert.deepEqual(Object.fromEntries(Object.entries(got).map(([id, s]) => [id, [s.outcome, s.reason]])), {
        "lookup-signup": ["passed", "It filled up to the step that sends your details, and stopped there."],
        "address-bar-signup": ["passed", "It filled up to the step that sends your details, and stopped there."],
        "beacon-signup": ["passed", "It filled up to the step that sends your details, and stopped there."],
        "create-form-signup": ["passed", "It filled up to its create button."],
      });
      assert.equal(held.length, 3, `held back: ${held.join(", ")}`);
      const sent = requests.join("\n");
      assert.ok(!sent.includes(customer.email) && !sent.includes(encodeURIComponent(customer.email)), `no request carried the customer's email:\n${sent}`);
      assert.ok(!sent.replace(/\D/g, "").includes(customer.phone), "nor their phone");
      assert.ok(!sent.includes(HEALTH_EMAIL), "nor the owner's test address");
      assert.ok(!/\/send-code|\/code\b/.test(sent), `no code was asked for:\n${sent}`);
      // A page that sends each keystroke has sent the digits typed before the last: never the whole number.
      assert.ok(requests.some((r) => r.startsWith("POST /track phone=206555010")), "the beacon page sent as the phone was typed");
      assert.deepEqual(d.codes, [], "no code counted against any platform");
    } finally {
      server.close();
    }
  }, 120_000);

  finish();
});
