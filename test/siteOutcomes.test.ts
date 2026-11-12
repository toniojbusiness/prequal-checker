// How a customer's runs' sites ended, told to the backend for the owner's Site problems panel
// (src/main/siteOutcomes.ts, src/main/api/siteOutcomeService.ts, POST /site-outcomes): each run's
// kind and category, its reason scrubbed so that nothing personal ever leaves the computer, sent a
// few at a time, tried again only where it surely wasn't taken; and the owner's panel's answer
// (GET /admin/runs?view=sites) made safe to show.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { redactor } from "../src/main/adapters/redact";
import { AdminService } from "../src/main/api/adminService";
import { ApiClient } from "../src/main/api/apiClient";
import { OUTCOMES_PER_REQUEST, SiteOutcomeService } from "../src/main/api/siteOutcomeService";
import type { ScrubContext } from "../src/main/report";
import { outcomeOf, REASON_LENGTH, reasonOf } from "../src/main/siteOutcomes";
import { agreesToOutcomes, TERMS } from "../src/main/api/terms";
import { ImproveSites } from "../src/main/improveSites";
import type { Profile } from "../src/shared/types";
import { testProfile } from "./profile";

type Handler = (req: IncomingMessage, res: ServerResponse, body: string) => void;
let answers: Handler[] = [];
let seen: Array<{ method: string; url: string; body: string }> = [];
let server: Server;
let base = "";
const json = (status: number, value: unknown): Handler => (_req, res) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(value));
};

beforeEach(async () => {
  answers = [];
  seen = [];
  server = createServer((req, res) => {
    const request = { method: req.method ?? "", url: req.url ?? "", body: "" };
    seen.push(request);
    const answer = answers[Math.min(seen.length - 1, answers.length - 1)] ?? json(202, { accepted: 1 });
    req.on("data", (chunk: Buffer) => (request.body += chunk.toString()));
    req.on("end", () => answer(req, res, request.body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const api = () => new ApiClient({ baseUrl: base, token: async () => "token", retryDelayMs: 1 });
/** Waits until `done` (a batch's timer has fired and its request come), 5 s at most. */
async function until(done: () => boolean): Promise<void> {
  for (const end = Date.now() + 5000; !done() && Date.now() < end; ) await new Promise((resolve) => setTimeout(resolve, 10));
}
const CATALOG = "20261027T120000Z-3fa9c2b41d07";

/** A profile as a customer's is: every detail filled in, a saved password, a pet. */
const PROFILE: Profile = {
  ...testProfile,
  firstName: "Zelinda",
  middleName: "Marguerite",
  lastName: "Quarrington",
  email: "zelinda.q@example.com",
  username: "zquarrington",
  accountPassword: "Tr0ub4dor&Horse!",
  employerName: "Acme Robotics",
  driversLicenseNumber: "Q1234567",
  securityAnswer: "Brockhurst",
  petName: "Biscuit",
  sitePasswords: { "acme-signup": "SitePass#9921" },
};

/** Every value saved in the profile, as savedValuesHere collects them, and the account's email: what scrub takes out. */
function contextOf(profile: Profile, account = "owner.of.account@example.com"): ScrubContext {
  const values: string[] = [];
  const collect = (value: unknown): void => {
    if (typeof value === "string") values.push(value);
    else if (typeof value === "number" && Number.isFinite(value)) values.push(String(value));
    else if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === "object") Object.values(value).forEach(collect);
  };
  collect(profile);
  return { secrets: [...values, account], home: "/Users/zelinda" };
}

test("outcomes are told only for an account that accepted the privacy policy that says so, or a later one", () => {
  assert.equal(TERMS.siteOutcomes, "2026-12");
  assert.ok(TERMS.version >= TERMS.siteOutcomes, "the current terms say outcomes are sent");
  assert.equal(agreesToOutcomes("2026-12"), true);
  assert.equal(agreesToOutcomes("2027-03"), true);
  assert.equal(agreesToOutcomes("2026-11"), false, "the policy that kept results on the computer");
  assert.equal(agreesToOutcomes(null), false);
});

test("until the account agreed, or with Help improve sites off, nothing is kept or sent, and those waiting are dropped", async () => {
  let allowed = false;
  const outcomes = new SiteOutcomeService(api(), { signedIn: () => true, allowed: () => allowed, app: { version: "1.3.7", platform: "darwin" }, context: () => ({ secrets: [], home: "" }), batchMs: 60_000 });
  outcomes.add("acme-signup", CATALOG, false, { kind: "made" });
  await outcomes.flush();
  assert.deepEqual([outcomes.pending(), seen.length], [0, 0]);
  allowed = true;
  outcomes.add("acme-signup", CATALOG, false, { kind: "made" });
  assert.equal(outcomes.pending(), 1);
  // Turned off before the batch went: dropped, never sent.
  allowed = false;
  await outcomes.flush();
  assert.deepEqual([outcomes.pending(), seen.length], [0, 0]);
});

test("Help improve sites is on until turned off on this computer, and remembered; a choice that can't be read is off", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "improve-sites-"));
  try {
    const file = path.join(dir, "improve-sites.json");
    assert.equal(new ImproveSites(file).enabled(), true);
    assert.equal(existsSync(file), false, "nothing is written for the default");
    new ImproveSites(file).set(false);
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { on: false });
    assert.equal(new ImproveSites(file).enabled(), false);
    new ImproveSites(file).set(true);
    assert.equal(new ImproveSites(file).enabled(), true);
    writeFileSync(file, "{not json");
    assert.equal(new ImproveSites(file).enabled(), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a run's end is told as its kind, and for one that made no account a category in a word", () => {
  assert.deepEqual(outcomeOf({ state: "done", reason: "Account created." }), { kind: "made" });
  assert.deepEqual(outcomeOf({ state: "done", reason: "Account already exists", account: "existing" }), { kind: "account-exists" });
  assert.deepEqual(outcomeOf({ state: "skipped", reason: "Left out: CleanTalk lists this address" }), { kind: "skipped", category: "spam-filter", reason: "Left out: CleanTalk lists this address" });
  // A bot wall the run ended at is skipped, as a YOLO run skips it, whatever its state.
  assert.deepEqual(outcomeOf({ state: "needs-user", reason: "Please tick the box", need: "bot-check", wall: "showed a bot check" })?.category, "bot-check");
  assert.deepEqual(outcomeOf({ state: "failed", reason: "net::ERR_CONNECTION_RESET", wall: "blocked the connection (ERR_CONNECTION_RESET)" }), { kind: "skipped", category: "blocked", reason: "net::ERR_CONNECTION_RESET" });
  assert.deepEqual(outcomeOf({ state: "failed", reason: "The site showed an Access Denied page.", wall: "showed an Access Denied page" })?.category, "access-denied");
  assert.deepEqual(outcomeOf({ state: "needs-user", reason: "Enter the code", need: "code" }), { kind: "needs-you", category: "code", reason: "Enter the code" });
  assert.equal(outcomeOf({ state: "needs-user", reason: "Have a look" })?.category, "review");
  const failed = (reason: string, timedOut = false) => outcomeOf({ state: "failed", reason, timedOut })?.category;
  assert.equal(failed("Stopped at the 540 s time limit (--time-limit)", true), "timeout");
  assert.equal(failed("Timed out waiting for the site's form"), "timeout");
  assert.equal(failed("net::ERR_NAME_NOT_RESOLVED"), "network");
  assert.equal(failed('Couldn\'t find the "Join" button'), "page-changed");
  assert.equal(failed('No option "WA" in #state'), "page-changed");
  assert.equal(failed("Page script failed: TypeError: x is undefined"), "error");
  // A run stopped part way, or waiting in the queue, didn't end on its site.
  for (const state of ["stopped", "queued", "running"] as const) assert.equal(outcomeOf({ state, reason: "Stopped" }), null);
  // A hard-pull application filled for the user to submit: the site worked, under Needs you or in front of them.
  assert.deepEqual(outcomeOf({ state: "needs-user", reason: "Application filled, ready for you to submit.", need: "review", ready: true }), { kind: "ready" });
  assert.deepEqual(outcomeOf({ state: "done", reason: "Application filled, ready for you to submit.", ready: true }), { kind: "ready" });
  // One stopped part way, or failed before it was filled, isn't.
  assert.equal(outcomeOf({ state: "stopped", reason: "Stopped", ready: true }), null);
  assert.equal(outcomeOf({ state: "failed", reason: "Couldn't find the email box", ready: false })?.kind, "failed");
});

test("a reason is sent as one short line: no page's words, link's path or query, code, or anything saved on the computer", () => {
  const context = contextOf(PROFILE);
  assert.equal(reasonOf('Couldn\'t find the "Continue" button', context), 'Couldn\'t find the "…" button');
  assert.equal(reasonOf("Timed out at https://shop.example.com/account/zelinda/create?email=x#step", context), "Timed out at https://shop.example.com");
  assert.equal(reasonOf("The site didn't move on. It says: Hello Ms. Brightwater, check your entry (the site says: invalid entry for Brightwater)", context), "The site didn't move on. It says: …)");
  assert.equal(reasonOf("Enter the 6-digit code 482913 the site emailed", context), "Enter the 6-digit code [number] the site emailed");
  assert.equal(reasonOf("x".repeat(REASON_LENGTH * 3), context).length, REASON_LENGTH);
});

test("what a site said is sent as its kind alone, a fixed label beside the \"…\", never its words", () => {
  const context = contextOf(PROFILE);
  const said = (words: string) => reasonOf(`The site hasn't created the account yet. It says: "${words}" Fix anything it highlighted and click "Create" in the panel yourself.`, context);
  assert.equal(said("An account is already registered with <email>. Please log in or use a different email address."), "The site hasn't created the account yet. It says: … [email registered]");
  assert.equal(said("This phone number is already registered."), "The site hasn't created the account yet. It says: … [person registered]");
  assert.equal(said("Password must be at least 12 characters and include a symbol."), "The site hasn't created the account yet. It says: … [password rules]");
  assert.equal(said("Please enter a valid email address."), "The site hasn't created the account yet. It says: … [invalid email]");
  assert.equal(said("reCAPTCHA verification failed, please try again."), "The site hasn't created the account yet. It says: … [bot check]");
  assert.equal(said("Too many attempts. Try again later."), "The site hasn't created the account yet. It says: … [try again later]");
  assert.equal(said("Something went wrong on our end."), "The site hasn't created the account yet. It says: … [site error]");
  assert.equal(said("Zelinda, welcome aboard Quarrington Lines"), "The site hasn't created the account yet. It says: …");
  // A box's own words, and a reply's.
  assert.equal(reasonOf('The site hasn\'t created the account yet. For "Phone" it says: Enter a valid phone number.', context), 'The site hasn\'t created the account yet. For "…" it says: … [phone]');
  assert.equal(reasonOf('The site hasn\'t created the account yet. It answered: "Email <email> has already been taken".', context), "The site hasn't created the account yet. It answered: … [email registered]");
  // Quoted words that aren't what a site said get no label: a button's, a box's.
  assert.equal(reasonOf('Timed out waiting for "#phone"', context), 'Timed out waiting for "…"');
});

test("personal data never leaves: whatever a run's reason says of the profile, the request the backend gets holds none of it", async () => {
  const redact = redactor(PROFILE);
  // As runs end: their messages, the profile's values in them as a site writes them back, redacted for the profile as recordOutcome saves them.
  const reasons = [
    'Couldn\'t answer "Zelinda Quarrington, born 01/15/1990" from your profile (the site says: Zelinda, your SSN 123-45-6789 doesn\'t match)',
    "The site didn't move on from its account step. For \"Email\" it says: zelinda.q@example.com is already registered to Zelinda M. Quarrington.",
    "Timed out at https://acme.example.com/apply?first=Zelinda&last=Quarrington&dob=1990-01-15&ssn=123456789&zip=98101",
    "Couldn't type (206) 555-0100 into #phone, or 2065550100, for 1 Main Street, Apt 2, Seattle WA 98101",
    "Income $85,000.00 and rent $1,800 refused for Acme Robotics; licence Q1234567; answer Brockhurst",
    "Password Tr0ub4dor&Horse! and SitePass#9921 refused; How old is Biscuit? asks the site",
    "Enter the code 734021 sent to z***@example.com and to zelinda.q@example.com, then click Continue in the sidebar",
    "Your account owner.of.account@example.com is signed in; the app's folder /Users/zelinda/Library/Application Support/OneProfile",
    "May 14, 1990 and January 15, 1990 and 15.01.1990 and 19900115 written back; last four 6789",
  ];
  const outcomes = new SiteOutcomeService(api(), { signedIn: () => true, allowed: () => true, app: { version: "1.3.7", platform: "darwin" }, context: () => contextOf(PROFILE), batchMs: 60_000 });
  for (const reason of reasons) outcomes.add("acme-signup", CATALOG, false, outcomeOf({ state: "failed", reason: redact(reason.trim()) })!);
  await outcomes.flush();
  assert.equal(seen.length, 1);
  const sent = seen[0]!.body;
  const forbidden = [
    "Zelinda", "Marguerite", "Quarrington", "zelinda.q", "zquarrington", "example.com/apply", "first=", "dob=", "ssn=", "zip=",
    "123-45-6789", "123456789", "6789", "1990", "01/15", "15.01", "19900115",
    "206", "555-0100", "2065550100", "1 Main", "Main Street", "Seattle", "98101",
    "85,000", "85000", "1,800", "Acme Robotics", "Q1234567", "Brockhurst", "Tr0ub4dor", "SitePass", "Biscuit",
    "734021", "482913", "owner.of.account", "/Users/zelinda", "Brightwater",
  ];
  for (const value of forbidden) assert.ok(!sent.includes(value), `${value} sent: ${sent}`);
  const body = JSON.parse(sent);
  assert.deepEqual(Object.keys(body).sort(), ["app", "outcomes", "test"]);
  assert.deepEqual(body.app, { version: "1.3.7", platform: "darwin" });
  for (const outcome of body.outcomes) {
    assert.deepEqual(Object.keys(outcome).sort(), ["catalog", "category", "kind", "reason", "siteId"]);
    assert.ok(outcome.reason.length <= REASON_LENGTH);
  }
  // Still worth reading: what the app did, around what was taken out.
  assert.match(body.outcomes[2].reason, /^Timed out at https:\/\/acme\.example\.com$/);
});

test("outcomes go together after the batch's wait, 50 a request, a test run's apart from customers'; one made says no reason", async () => {
  const outcomes = new SiteOutcomeService(api(), { signedIn: () => true, allowed: () => true, app: { version: "1.3.7", platform: "win32" }, context: () => ({ secrets: [], home: "" }), batchMs: 20 });
  for (let i = 0; i < 3; i++) outcomes.add(`site-${i}`, CATALOG, false, { kind: "made", reason: "Account created for you" } as never);
  outcomes.add("site-test", null, true, { kind: "failed", category: "network", reason: "net::ERR_NAME_NOT_RESOLVED" });
  assert.equal(seen.length, 0);
  await until(() => seen.length >= 2);
  assert.equal(seen.length, 2);
  const [customers, tests] = seen.map((request) => JSON.parse(request.body));
  assert.deepEqual([seen[0]!.method, seen[0]!.url], ["POST", "/site-outcomes"]);
  assert.deepEqual([customers.test, customers.outcomes.length, customers.outcomes[0]], [false, 3, { siteId: "site-0", catalog: CATALOG, kind: "made", reason: "Account created for you" }]);
  assert.deepEqual([tests.test, tests.outcomes], [true, [{ siteId: "site-test", catalog: null, kind: "failed", category: "network", reason: "net::ERR_NAME_NOT_RESOLVED" }]]);

  // Both requests are seen before the send that made them has ended; it ends first, so what comes next waits on nothing.
  await outcomes.flush();
  seen = [];
  // The 50th sends at once; the 5 after it go with the next flush (the app quitting, or their batch's wait).
  for (let i = 0; i < OUTCOMES_PER_REQUEST + 5; i++) outcomes.add("site-many", CATALOG, false, { kind: "made" });
  await outcomes.flush();
  assert.equal(outcomes.pending(), 5);
  await outcomes.flush();
  assert.deepEqual(seen.map((request) => JSON.parse(request.body).outcomes.length), [OUTCOMES_PER_REQUEST, 5]);
  assert.equal(outcomes.pending(), 0);
});

test("a batch the backend couldn't take is kept to try again; one it refused, or that may have been taken, isn't sent again", async () => {
  const outcomes = new SiteOutcomeService(api(), { signedIn: () => true, allowed: () => true, app: { version: "1.3.7", platform: "darwin" }, context: () => ({ secrets: [], home: "" }), batchMs: 60_000 });
  answers = [json(503, { message: "Service Unavailable" })];
  outcomes.add("acme-signup", CATALOG, false, { kind: "made" });
  await outcomes.flush();
  assert.equal(outcomes.pending(), 1);
  answers = [json(400, { error: "bad_request" })];
  seen = [];
  await outcomes.flush();
  assert.deepEqual([seen.length, outcomes.pending()], [1, 0]);
  // Throttled: kept.
  answers = [json(429, { message: "Too Many Requests" })];
  outcomes.add("acme-signup", CATALOG, false, { kind: "made" });
  await outcomes.flush();
  assert.equal(outcomes.pending(), 1);
  outcomes.reset();
});

test("an account's day of outcomes full stops them until the next day; signed out, those waiting are forgotten; signed out, nothing is sent", async () => {
  let now = Date.parse("2026-10-28T15:00:00Z");
  let signedIn = true;
  const outcomes = new SiteOutcomeService(api(), { signedIn: () => signedIn, allowed: () => true, app: { version: "1.3.7", platform: "darwin" }, context: () => ({ secrets: [], home: "" }), now: () => now, batchMs: 60_000 });
  answers = [json(429, { error: "site_outcomes_limit", perDay: 10000, nextAt: "2026-10-29T00:00:00Z" })];
  outcomes.add("acme-signup", CATALOG, false, { kind: "made" });
  await outcomes.flush();
  outcomes.add("acme-signup", CATALOG, false, { kind: "made" });
  assert.deepEqual([outcomes.pending(), seen.length], [0, 1]);
  now = Date.parse("2026-10-29T00:00:01Z");
  outcomes.add("acme-signup", CATALOG, false, { kind: "made" });
  assert.equal(outcomes.pending(), 1);
  signedIn = false;
  seen = [];
  await outcomes.flush();
  assert.deepEqual([seen.length, outcomes.pending()], [0, 1]);
  outcomes.reset();
  assert.equal(outcomes.pending(), 0);
  // With no backend, nothing is kept.
  const none = new SiteOutcomeService(null, { signedIn: () => true, allowed: () => true, app: { version: "1.3.7", platform: "darwin" }, context: () => ({ secrets: [], home: "" }) });
  none.add("acme-signup", CATALOG, false, { kind: "made" });
  assert.equal(none.pending(), 0);
});

test("the owner's Site problems panel asks GET /admin/runs?view=sites, the test runs' with test=true, and shows only what it can: each site named and its file", async () => {
  const site = (siteId: unknown, extra: Record<string, unknown> = {}) => ({
    siteId,
    week: { made: 1, exists: 0, skipped: 0, failed: 3, needsYou: 0 },
    recent: { made: 0, failed: 3 },
    usual: { made: 20, failed: "lots" },
    recentRate: 0,
    usualRate: 1,
    changed: true,
    categories: [{ category: "page-changed", count: 3 }, { category: "gremlins", count: 9 }],
    samples: [{ at: "2026-10-28T12:00:00Z", kind: "failed", category: "page-changed", reason: "Couldn't find the email box", appVersion: "1.3.7", platform: "darwin", catalog: CATALOG }, { at: "never", kind: "failed", category: "error", reason: "x" }],
    lastProblemAt: "2026-10-28T12:00:00Z",
    lastCatalog: CATALOG,
    ...extra,
  });
  answers = [json(200, { test: false, since: "2026-09-29", days: 30, totals: { made: 21, exists: 0, skipped: 0, failed: 3, needsYou: 0, sites: 4 }, sites: [site("acme-signup"), site("../etc/passwd"), site(42), site("zen-signup", { usualRate: 7 })] })];
  const admin = new AdminService(api(), () => true);
  const answer = await admin.siteProblems(false, (id) => (id === "acme-signup" ? "Acme" : null));
  assert.deepEqual([seen[0]?.method, seen[0]?.url], ["GET", "/admin/runs?view=sites"]);
  assert.equal(answer.state, "ready");
  const [acme, zen] = answer.data!.sites;
  assert.equal(answer.data!.sites.length, 2);
  assert.deepEqual([acme?.name, acme?.file, acme?.categories, acme?.samples.length, acme?.usual], ["Acme", "src/main/sites/acme-signup.ts", [{ category: "page-changed", count: 3 }], 1, { made: 20, exists: 0, ready: 0, skipped: 0, failed: 0, needsYou: 0 }]);
  assert.deepEqual([zen?.name, zen?.usualRate], [null, null]);
  await admin.siteProblems(true);
  assert.equal(seen[1]?.url, "/admin/runs?view=sites&test=true");
  assert.deepEqual(await new AdminService(api(), () => false).siteProblems(false), { state: "unknown", data: null, problem: null });
});
