// The inbox cleanup (src/main/inboxCleanup.ts) with made-up emails and stand-in senders: which
// sites and senders it looks at, which emails it unsubscribes by and which never, one unsubscribe
// per sender, a failed one tried again a day later at most three times, and the saved record,
// sealed, that keeps no address. No real email content, and nothing is sent anywhere.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { SiteRecord } from "../src/shared/types";
import type { Adapter } from "../src/main/adapters/types";
import { listUnsubscribe, marketingEmail, type GmailMessage, type MessagePart } from "../src/main/gmail/extract";
import { GmailBusy, unlessBusy } from "../src/main/gmail/poll";
import { cleanupFile, cleanupSites, dueAgain, InboxCleanup, MAIL_ONLY, MAX_ATTEMPTS, RETRY_MS, runCleanup, sharedSenders, SHARED_SITES, type AccountEntry, type Attempt, type CleanupDeps, type CleanupSite, type SenderEntry } from "../src/main/inboxCleanup";

const b64url = (s: string) => Buffer.from(s, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

let ids = 0;
/** A message as Gmail's API gives it in "metadata" format: labels and the headers asked for, no body unless `html`. */
function message(over: { from?: string; subject?: string; labels?: string[]; unsubscribe?: string; oneClick?: boolean; html?: string; at?: number }): GmailMessage {
  const headers = [{ name: "From", value: over.from ?? "Example Deals <deals@email.example.com>" }, { name: "Subject", value: over.subject ?? "Our fall sale starts now" }];
  if (over.unsubscribe !== undefined) headers.push({ name: "List-Unsubscribe", value: over.unsubscribe });
  if (over.oneClick) headers.push({ name: "List-Unsubscribe-Post", value: "List-Unsubscribe=One-Click" });
  const parts: MessagePart[] = over.html === undefined ? [] : [{ mimeType: "text/html", body: { data: b64url(over.html) } }];
  return { id: `m${++ids}`, internalDate: String(over.at ?? Date.UTC(2026, 9, 10)), labelIds: over.labels ?? ["INBOX", "CATEGORY_PROMOTIONS"], payload: { mimeType: "multipart/alternative", headers, parts } };
}

const ONE_CLICK = "<https://list.example.net/u/abc>";

test("marketing: Promotions or a mailing list's header, never Updates, Spam, a code, a welcome, an order or an account notice", () => {
  assert.equal(marketingEmail(message({})), true, "Promotions");
  assert.equal(marketingEmail(message({ labels: ["INBOX"], unsubscribe: ONE_CLICK })), true, "a list's header, in the Primary tab");
  assert.equal(marketingEmail(message({ labels: ["INBOX"] })), false, "neither");
  assert.equal(marketingEmail(message({ labels: ["INBOX", "CATEGORY_UPDATES"], unsubscribe: ONE_CLICK })), false, "Gmail's Updates: receipts, bills");
  assert.equal(marketingEmail(message({ labels: ["SPAM", "CATEGORY_PROMOTIONS"] })), false, "spam");
  for (const subject of [
    "Welcome to Example!",
    "Your verification code is 123456",
    "Confirm your email address",
    "Your order #1234 has shipped",
    "Your receipt from Example",
    "Reset your password",
    "Security alert: new sign-in",
    "Your account has been created",
    "Your application decision",
    "You're pre-qualified!",
    "Your booking is confirmed",
    "Your statement is ready",
    "Changes to our privacy policy",
  ]) {
    assert.equal(marketingEmail(message({ subject, unsubscribe: ONE_CLICK })), false, subject);
  }
  assert.equal(marketingEmail(message({ subject: "20% off everything this weekend", unsubscribe: ONE_CLICK })), true);
});

test("a List-Unsubscribe header's https and mailto addresses", () => {
  assert.deepEqual(listUnsubscribe(message({ unsubscribe: `<mailto:leave@example.com>, ${ONE_CLICK}` })), { https: true, mailto: true });
  assert.deepEqual(listUnsubscribe(message({ unsubscribe: "<mailto:leave@example.com?subject=unsubscribe>" })), { https: false, mailto: true });
  assert.deepEqual(listUnsubscribe(message({})), { https: false, mailto: false });
});

test("waits out Gmail's too many requests, longer each time, then gives up with it", async () => {
  const sleeps: number[] = [];
  const sleep = async (ms: number) => void sleeps.push(ms);
  let calls = 0;
  assert.equal(await unlessBusy(async () => (++calls < 3 ? Promise.reject(new GmailBusy()) : "ok"), new AbortController().signal, sleep), "ok");
  assert.deepEqual(sleeps, [4000, 8000]);
  sleeps.length = 0;
  await assert.rejects(unlessBusy(async () => Promise.reject(new GmailBusy(60_000)), new AbortController().signal, sleep, 3), GmailBusy);
  assert.deepEqual(sleeps, [60_000, 60_000], "as long as Gmail says, when longer");
  await assert.rejects(unlessBusy(async () => Promise.reject(new Error("Gmail answered 500")), new AbortController().signal, sleep), /500/);
});

const signup = (id: string, allowedDomains: string[], from?: string[]): Adapter => ({ kind: "signup", id, name: id[0]!.toUpperCase() + id.slice(1), startUrl: `https://${allowedDomains[0]}/`, allowedDomains, ...(from ? { emailed: { from } } : {}), fill: async () => "final-step" }) as Adapter;
const record = (over: Partial<SiteRecord>): SiteRecord => ({ state: "submitted", done: true, reason: "", at: "2026-10-01T12:00:00.000Z", ...over });

test("the sites: sign-ups a run made the account on, with their own senders, a platform's left out", () => {
  const stores = Array.from({ length: SHARED_SITES + 1 }, (_, i) => signup(`store${i}`, [`store${i}.com`, "shop.app"], [`store${i}.com`, "shopifyemail.com"]));
  const adapters = [signup("costco", ["costco.com"], ["email.costco.com"]), signup("target", ["target.com"]), signup("kohls", ["kohls.com"]), ...stores];
  assert.deepEqual([...sharedSenders(adapters)].sort(), ["shop.app", "shopifyemail.com"]);
  const records = { costco: record({ account: "created" }), target: record({ account: "existing" }), kohls: record({ done: false }), store0: record({ account: "created" }) };
  const sites = cleanupSites(adapters, records);
  assert.deepEqual(sites.map((s) => [s.id, s.senders]), [["costco", ["costco.com", "email.costco.com"]], ["store0", ["store0.com"]]], "not an account the profile had, nor a site without one");
  assert.equal(sites[0]!.since, Date.parse("2026-10-01T11:00:00.000Z"), "from an hour before the run ended");
});

/** Stand-in Gmail and senders: `inbox` by sender, and what each unsubscribe was asked for. */
function deps(inbox: GmailMessage[], answer: Partial<Record<"oneClick" | "page", Attempt>> = {}) {
  const asked: string[] = [];
  const read: string[] = [];
  let now = Date.UTC(2026, 9, 17, 9);
  const d: CleanupDeps = {
    messages: async () => [...inbox].sort((a, b) => Number(b.internalDate) - Number(a.internalDate)),
    message: async (id) => {
      read.push(id);
      return inbox.find((m) => m.id === id)!;
    },
    oneClick: async (href) => {
      asked.push(`one-click ${href}`);
      return answer.oneClick ?? { state: "unsubscribed", how: "one-click" };
    },
    page: async (href) => {
      asked.push(`page ${href}`);
      return answer.page ?? { state: "unsubscribed", how: "page" };
    },
    pause: async () => undefined,
    now: () => now,
  };
  return { deps: d, asked, read, later: (ms: number) => (now += ms) };
}

const SITE: CleanupSite = { id: "example", name: "Example", senders: ["example.com"], since: 0 };

test("unsubscribes once per sender, by its newest marketing email: one-click where offered, else its page", async () => {
  const inbox = [
    message({ from: "deals@email.example.com", unsubscribe: "<https://list.example.net/u/old>", oneClick: true, at: 1 }),
    message({ from: "deals@email.example.com", unsubscribe: `<mailto:x@example.com>, ${ONE_CLICK}`, oneClick: true, at: 2 }),
    message({ from: "Example News <news@example.com>", unsubscribe: "<https://example.com/prefs?u=1>", at: 3 }),
  ];
  const { deps: d, asked, read } = deps(inbox);
  const account: AccountEntry = { senders: {} };
  const counts = await runCleanup([SITE], account, "salt", d, new AbortController().signal);
  assert.deepEqual(asked, ["page https://example.com/prefs?u=1", "one-click https://list.example.net/u/abc"]);
  assert.deepEqual(read, [], "no body read where the header has an https address");
  assert.deepEqual(counts, { checked: 1, unsubscribed: 2, needsYou: 0, failed: 0 });
  const senders = Object.values(account.senders).sort((a, b) => a.domain.localeCompare(b.domain));
  assert.deepEqual(senders.map((s) => [s.domain, s.state, s.how, s.attempts, s.site]), [["email.example.com", "unsubscribed", "one-click", 1, "example"], ["example.com", "unsubscribed", "page", 1, "example"]]);
  assert.ok(Object.keys(account.senders).every((key) => /^[0-9a-f]{64}$/.test(key)), "addresses kept only as salted hashes");
  assert.ok(!JSON.stringify(account).includes("deals@"), "no address kept");

  asked.length = 0;
  await runCleanup([SITE], account, "salt", d, new AbortController().signal);
  assert.deepEqual(asked, [], "never again once unsubscribed");
});

test("never by an account, order or code email, even the newest: an older marketing one of the same sender's instead", async () => {
  const inbox = [
    message({ subject: "Your order has shipped", unsubscribe: "<https://example.com/u/order>", oneClick: true, labels: ["INBOX", "CATEGORY_UPDATES"], at: 5 }),
    message({ subject: "Your verification code", unsubscribe: "<https://example.com/u/code>", oneClick: true, at: 4 }),
    message({ subject: "New arrivals for fall", unsubscribe: "<https://example.com/u/news>", oneClick: true, at: 3 }),
  ];
  const { deps: d, asked } = deps(inbox);
  await runCleanup([SITE], { senders: {} }, "salt", d, new AbortController().signal);
  assert.deepEqual(asked, ["one-click https://example.com/u/news"]);
});

test("without an https header: the body's unsubscribe link, read from the whole email; mailto only is left to the user", async () => {
  const body = message({ html: '<p>Deals!</p><a href="https://click.example.com/unsub?x=1&amp;y=2">Unsubscribe</a>', at: 2 });
  const mailOnly = message({ from: "news@example.com", labels: ["INBOX"], unsubscribe: "<mailto:leave@example.com>", at: 1 });
  const { deps: d, asked, read } = deps([body, mailOnly]);
  const account: AccountEntry = { senders: {} };
  const counts = await runCleanup([SITE], account, "salt", d, new AbortController().signal);
  assert.deepEqual(asked, ["page https://click.example.com/unsub?x=1&y=2"]);
  assert.deepEqual(read, [body.id, mailOnly.id]);
  assert.deepEqual(counts, { checked: 1, unsubscribed: 1, needsYou: 1, failed: 0 });
  const left = Object.values(account.senders).find((s) => s.domain === "example.com")!;
  assert.equal(left.state, "needs-you");
  assert.equal(left.why, MAIL_ONLY.why);
});

test("a failed unsubscribe is tried again a day later, three times at most; one left to the user never", async () => {
  const inbox = [message({ unsubscribe: ONE_CLICK, oneClick: true })];
  const failing = deps(inbox, { oneClick: { state: "failed", why: "Its sender answered 500." } });
  const account: AccountEntry = { senders: {} };
  const run = () => runCleanup([SITE], account, "salt", failing.deps, new AbortController().signal);
  await run();
  await run();
  assert.equal(failing.asked.length, 1, "not again the same day");
  for (let i = 1; i < MAX_ATTEMPTS + 2; i++) {
    failing.later(RETRY_MS);
    await run();
  }
  assert.equal(failing.asked.length, MAX_ATTEMPTS);
  assert.equal(Object.values(account.senders)[0]!.attempts, MAX_ATTEMPTS);

  const entry = (over: Partial<SenderEntry>): SenderEntry => ({ site: "x", domain: "example.com", state: "failed", at: new Date(0).toISOString(), attempts: 1, ...over });
  assert.equal(dueAgain(undefined, 0), true);
  assert.equal(dueAgain(entry({}), RETRY_MS), true);
  assert.equal(dueAgain(entry({ state: "needs-you" }), RETRY_MS * 10), false);
  assert.equal(dueAgain(entry({ state: "unsubscribed" }), RETRY_MS * 10), false);
});

test("a stop ends it before the next site", async () => {
  const stop = new AbortController();
  const { deps: d } = deps([message({ unsubscribe: ONE_CLICK, oneClick: true })]);
  d.oneClick = async () => {
    stop.abort(new Error("You stopped it."));
    return { state: "unsubscribed", how: "one-click" };
  };
  const done: number[] = [];
  await assert.rejects(runCleanup([SITE, { ...SITE, id: "other" }], { senders: {} }, "salt", d, stop.signal, (n) => done.push(n)), /You stopped it/);
  assert.deepEqual(done, [1]);
});

/** Reversible, and not plaintext: a file read without it isn't the JSON written. */
const vault = {
  encrypt: (text: string) => Buffer.from(`enc:${Buffer.from(text).toString("base64")}`),
  decrypt: (data: Buffer) => {
    const s = data.toString();
    if (!s.startsWith("enc:")) throw new Error("not encrypted with this vault");
    return Buffer.from(s.slice(4), "base64").toString();
  },
};

function cleanup(over: { account?: string | null; sites?: CleanupSite[]; inbox?: GmailMessage[] } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "pq-inbox-"));
  const views: unknown[] = [];
  const warnings: string[] = [];
  const stand = deps(over.inbox ?? [message({ unsubscribe: ONE_CLICK, oneClick: true })]);
  const store = new InboxCleanup({
    file: () => cleanupFile(dir),
    vault: () => vault,
    account: async () => (over.account === undefined ? "sam@gmail.com" : over.account),
    sites: async () => over.sites ?? [SITE],
    name: (id) => (id === "example" ? "Example" : undefined),
    deps: stand.deps,
    publish: (view) => views.push(view),
    warn: (m) => warnings.push(m),
  });
  return { store, dir, views, warnings, stand };
}

test("off until turned on; Clean up now then runs, records each site's senders, and the card's view lists them", async () => {
  const { store, dir, stand } = cleanup();
  assert.deepEqual(await store.view(), { on: false, withSchedule: false, connected: true, going: null, last: null, sites: [] });
  await assert.rejects(store.start("you"), /Turn on Inbox cleanup first/);
  await store.set(true, true);
  assert.equal(store.withSchedule(), true);
  const { done } = await store.start("you");
  assert.equal(store.running(), true);
  await assert.rejects(store.start("you"), /running already/, "one at a time");
  await done;
  assert.equal(store.running(), false);
  assert.deepEqual(stand.asked, ["one-click https://list.example.net/u/abc"]);
  const view = await store.view();
  assert.equal(view.last?.unsubscribed, 1);
  assert.equal(view.last?.checked, 1);
  assert.ok(view.last?.endedAt);
  assert.deepEqual(view.sites.map((s) => [s.name, s.senders.map((x) => [x.domain, x.state, x.how])]), [["Example", [["email.example.com", "unsubscribed", "one-click"]]]]);
  const saved = readFileSync(cleanupFile(dir));
  assert.ok(saved.toString().startsWith("enc:"), "sealed");
  assert.ok(!vault.decrypt(saved).includes("@email.example.com") && !vault.decrypt(saved).includes("sam@gmail.com"), "no address in the record");
});

test("no cleanup without Gmail connected; another Gmail account starts its own record", async () => {
  const { store } = cleanup({ account: null });
  await store.set(true, false);
  await assert.rejects(store.start("you"), /Connect Gmail first/);
  const view = await store.view();
  assert.equal(view.connected, false);
  assert.deepEqual(view.sites, []);
});

test("turning it off stops the cleanup going on, saying why", async () => {
  const { store, stand } = cleanup({ sites: [SITE, { ...SITE, id: "two", name: "Two" }] });
  await store.set(true, false);
  let release!: () => void;
  stand.deps.oneClick = () => new Promise((resolve) => (release = () => resolve({ state: "unsubscribed", how: "one-click" })));
  const { done } = await store.start("you");
  await new Promise((resolve) => setTimeout(resolve, 10));
  await store.set(false, false);
  release();
  await done;
  const view = await store.view();
  assert.equal(view.on, false);
  assert.equal(view.last?.note, "Inbox cleanup was turned off.");
  assert.equal(view.last?.checked, 1, "the site it was on, looked at whole");
  assert.equal(view.last?.unsubscribed, 1, "the one done before it stopped");
});
