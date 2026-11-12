// Pacing each platform's emailed codes per address: Shopify's known limit, the pause after a code
// that never came, and the limit learned from one.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { accountResult, CodeQuotas, countsAccounts, KNOWN_LIMITS, learnLimit, quotaFile, quotaState, type CodeRequest } from "../src/main/codeQuota";
import type { Platform } from "../src/main/platforms";

const MIN = 60_000;
const HOUR = 60 * MIN;
const T0 = Date.parse("2026-10-11T09:00:00Z");
const shopify: Platform = { id: "shopify", name: "Shopify", shared: true };
const acme: Platform = { id: "acme", name: "Acme", shared: true };
const shopifyLimit = { ...KNOWN_LIMITS.shopify!, source: "known" as const };
const asked = (minutes: number, result: CodeRequest["result"] = "received", site = "store-signup"): CodeRequest => ({ at: T0 + minutes * MIN, site, result });
/** Reversible, and not plaintext: a file read without it isn't the JSON written. */
const vault = {
  encrypt: (text: string) => Buffer.from(`enc:${Buffer.from(text).toString("base64")}`),
  decrypt: (data: Buffer) => {
    const s = data.toString();
    if (!s.startsWith("enc:")) throw new Error("not encrypted with this vault");
    return Buffer.from(s.slice(4), "base64").toString();
  },
};

test("Shopify is paced at 4 codes an address per 65 minutes: the 5th waits until the 1st leaves the window", () => {
  const four = [0, 1, 2, 3].map((m) => asked(m));
  assert.deepEqual(quotaState(shopify, four.slice(0, 3), shopifyLimit, T0 + 5 * MIN), { open: true });
  const state = quotaState(shopify, four, shopifyLimit, T0 + 5 * MIN);
  assert.equal(state.open, false);
  assert.equal(!state.open && state.until, T0 + 65 * MIN);
  assert.match(!state.open ? state.reason : "", /^Shopify sends one address about 4 codes per 65 min, and this one has had 4, so its sites wait until /);
  assert.deepEqual(quotaState(shopify, four, shopifyLimit, T0 + 65 * MIN), { open: true }, "open once the first code is 65 minutes old");
});

test("BigCommerce is paced at 4 new accounts an address per 60 minutes, which count its create runs, not codes", () => {
  const bigcommerce: Platform = { id: "bigcommerce", name: "BigCommerce", shared: true };
  assert.equal(countsAccounts(bigcommerce), true);
  assert.equal(countsAccounts(shopify), false);
  const limit = { ...KNOWN_LIMITS.bigcommerce!, source: "known" as const };
  // 2026-10-17: four made at 03:07-03:12, every create from 03:37 refused, four more from 04:09.
  const four = [0, 0.5, 1, 1.5].map((m) => asked(m, "received", `shop${m}-signup`));
  assert.deepEqual(quotaState(bigcommerce, four.slice(0, 3), limit, T0 + 2 * MIN), { open: true });
  const state = quotaState(bigcommerce, four, limit, T0 + 2 * MIN);
  assert.equal(!state.open && state.until, T0 + 60 * MIN);
  assert.equal(!state.open && state.accounts, true, "said to wait for new accounts, not codes");
  assert.match(!state.open ? state.reason : "", /^BigCommerce makes one address about 4 new accounts per 1 h, and this one has had 4, so its sites wait until /);
  assert.equal(quotaState(bigcommerce, four, limit, T0 + 30 * MIN).open, false, "still closed half an hour on, when 1.3.0 opened it");
  assert.equal(quotaState(bigcommerce, four.slice(0, 2), limit, T0 + 2 * MIN, 2).open, false, "create runs still going count too");
  assert.deepEqual(quotaState(bigcommerce, four, limit, T0 + 60 * MIN), { open: true });
});

test("a BigCommerce create refused is counted as a miss, so it closes the platform; a made one as received", () => {
  const ran = (over: Partial<Parameters<typeof accountResult>[0]>) => accountResult({ clicked: true, created: false, state: "parked", ...over });
  assert.equal(ran({ created: true, outcome: "submitted", state: "submitted" }), "received");
  // "The site hasn't created the account yet. It says: An internal error occurred..." sets it aside.
  assert.equal(ran({}), "missing", "set aside after the click: refused");
  assert.equal(ran({ state: "failed" }), "missing", "failed after the click: refused");
  assert.equal(ran({ outcome: "submitted", state: "submitted" }), "unknown", "sent, its account not finished yet");
  assert.equal(ran({ state: "cancelled" }), "unknown", "stopped part way");
  assert.equal(ran({ outcome: "existing-account", state: "stopped" }), null, "the store had the account: none new");
  assert.equal(ran({ clicked: false }), null, "never clicked: nothing asked of the platform");
  // The refusal recorded: the platform closes for its pause, though the window held fewer than 4.
  const bigcommerce: Platform = { id: "bigcommerce", name: "BigCommerce", shared: true };
  const limit = { ...KNOWN_LIMITS.bigcommerce!, source: "known" as const };
  const requests = [asked(0), asked(1), asked(2), asked(3), asked(61, "missing"), asked(62, "missing")];
  const state = quotaState(bigcommerce, requests, limit, T0 + 63 * MIN);
  assert.equal(state.open, false);
  assert.match(!state.open ? state.reason : "", /^BigCommerce stopped making this address new accounts at .* \(2 times in a row\)/);
  assert.equal(!state.open && state.until, T0 + (62 + 120) * MIN, "an hour, doubled for the second refusal in a row");
});

test("Koala is paced at 4 new accounts a computer per 60 minutes, and its \"Too many attempts\" closes it at once for an hour", () => {
  const koala: Platform = { id: "koala", name: "Koala", shared: true };
  assert.equal(countsAccounts(koala), true);
  const limit = { ...KNOWN_LIMITS.koala!, source: "known" as const };
  assert.equal(limit.per, "computer");
  // 2026-11-12: Allora, Amato's, Aqui es Texcoco, Avanti and Awake made at 05:13-05:16 UTC, every brand after refused.
  const four = [0, 1, 2, 3].map((m) => asked(m, "received", `brand${m}-signup`));
  assert.deepEqual(quotaState(koala, four.slice(0, 3), limit, T0 + 4 * MIN), { open: true });
  const paced = quotaState(koala, four, limit, T0 + 4 * MIN);
  assert.equal(!paced.open && paced.until, T0 + 60 * MIN);
  assert.equal(!paced.open && paced.computer, true, "said to wait for this computer, not this address");
  assert.match(!paced.open ? paced.reason : "", /^Koala makes one computer about 4 new accounts per 1 h, and this one has had 4, so its sites wait until /);
  assert.equal(quotaState(koala, four.slice(0, 2), limit, T0 + 4 * MIN, 2).open, false, "creates still going on this computer count too");
  // Refused, saying it is Koala's limit, with fewer than 4 in the window (an older run used them):
  // closed at once, where one refusal alone would be taken for the brand's own.
  const said = [asked(0), { ...asked(1, "missing"), platform: true as const }];
  const closed = quotaState(koala, said, limit, T0 + 2 * MIN);
  assert.equal(!closed.open && closed.until, T0 + 61 * MIN, "an hour after the refusal");
  assert.match(!closed.open ? closed.reason : "", /^Koala stopped making new accounts on this computer at .*, so its sites wait until /);
  assert.deepEqual(quotaState(koala, [asked(0), asked(1, "missing")], limit, T0 + 2 * MIN), { open: true }, "a refusal it didn't say was its limit is the brand's");
  const again = quotaState(koala, [...said, { ...asked(62, "missing"), platform: true as const }], limit, T0 + 63 * MIN);
  assert.equal(!again.open && again.until, T0 + (62 + 120) * MIN, "doubled while it keeps saying so");
});

test("CampusHub isn't paced, but two refusals in a row close it for 2 hours", () => {
  const campushub: Platform = { id: "campushub", name: "CampusHub", shared: true };
  assert.equal(countsAccounts(campushub), true);
  const limit = { ...KNOWN_LIMITS.campushub!, source: "known" as const };
  // 2026-11-12: 25 stores made in 18 minutes once it took accounts again.
  const many = Array.from({ length: 30 }, (_, i) => asked(i * 0.5, "received", `store${i}-signup`));
  assert.deepEqual(quotaState(campushub, many, limit, T0 + 16 * MIN, 8), { open: true });
  // One refusal can be the store's own (Los Angeles Harbor College's, among stores made).
  assert.deepEqual(quotaState(campushub, [...many, asked(20, "missing")], limit, T0 + 21 * MIN), { open: true });
  const two = quotaState(campushub, [...many, asked(20, "missing"), asked(21, "missing")], limit, T0 + 22 * MIN);
  assert.equal(!two.open && two.until, T0 + (21 + 120) * MIN);
  assert.match(!two.open ? two.reason : "", /^CampusHub stopped making new accounts on this computer at .* \(2 times in a row\), so its sites wait until /);
});

test("a limit per computer keeps one count for every address on it, and counts what is pending with any of them", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "pq-quota-"));
  try {
    const quotas = new CodeQuotas(() => quotaFile(dir), vault);
    const koala: Platform = { id: "koala", name: "Koala", shared: true };
    // 2026-11-10: two profiles made 5 between them before Koala refused both.
    for (const [m, email] of [[0, "a@example.com"], [1, "b@example.com"], [2, "a@example.com"]] as const) quotas.record(koala, email, asked(m, "received", `brand${m}-signup`));
    assert.equal(quotas.state(koala, "b@example.com", T0 + 3 * MIN).open, true);
    assert.equal(quotas.state(koala, "b@example.com", T0 + 3 * MIN, 0, 1).open, false, "a create going on with the other address counts");
    assert.equal(quotas.state(koala, "c@example.com", T0 + 3 * MIN, 1, 1).open, false);
    quotas.record(koala, "b@example.com", asked(3, "received", "brand3-signup"));
    const state = quotas.state(koala, "c@example.com", T0 + 4 * MIN);
    assert.equal(!state.open && state.until, T0 + 60 * MIN, "every address waits for the first create to leave the window");
    // A per-address platform still counts each address apart, whatever is pending elsewhere.
    for (const m of [0, 1, 2]) quotas.record(shopify, "a@example.com", asked(m));
    assert.equal(quotas.state(shopify, "b@example.com", T0 + 3 * MIN, 0, 4).open, true);
    const saved = vault.decrypt(readFileSync(quotaFile(dir)));
    assert.doesNotMatch(saved, /example\.com/, "no address is saved");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("codes being asked for count against the limit before their results are in", () => {
  const two = [0, 1].map((m) => asked(m, "unknown"));
  assert.equal(quotaState(shopify, two, shopifyLimit, T0 + 3 * MIN, 1).open, true);
  assert.equal(quotaState(shopify, two, shopifyLimit, T0 + 3 * MIN, 2).open, false);
});

test("a code that never came closes the platform for its pause, doubling with each further refusal", () => {
  const once = [asked(-3), asked(-2), asked(-1), asked(0), asked(1, "missing")];
  const state = quotaState(shopify, once, shopifyLimit, T0 + 2 * MIN);
  assert.equal(!state.open && state.until, T0 + 1 * MIN + 3 * HOUR);
  assert.match(!state.open ? state.reason : "", /^Shopify stopped sending this address codes at .*, so its sites wait until /);
  const twice = [...once, asked(1 + 3 * 60, "missing")];
  const longer = quotaState(shopify, twice, shopifyLimit, T0 + 4 * HOUR);
  assert.equal(!longer.open && longer.until, T0 + (1 + 3 * 60) * MIN + 6 * HOUR);
  assert.match(!longer.open ? longer.reason : "", /\(2 times in a row\)/);
  // A code that comes again ends the pause.
  assert.equal(quotaState(shopify, [...twice, asked(1 + 4 * 60)], shopifyLimit, T0 + 5 * HOUR).open, true);
});

test("one code that never came, below a known limit, is the site's: the platform stays open; a second in a row closes it", () => {
  // American Freight's code never came, minutes after Allbirds' did, on Shopify (2026-10-12).
  const one = [asked(0, "received", "allbirds-signup"), asked(1, "missing", "americanfreight-signup")];
  assert.deepEqual(quotaState(shopify, one, shopifyLimit, T0 + 2 * MIN), { open: true });
  // It still counts as a code asked for, against the window.
  assert.equal(quotaState(shopify, [...one, asked(2), asked(3)], shopifyLimit, T0 + 4 * MIN, 1).open, false);
  const two = [...one, asked(5, "missing", "parachute-signup")];
  const state = quotaState(shopify, two, shopifyLimit, T0 + 6 * MIN);
  assert.equal(!state.open && state.until, T0 + 5 * MIN + 6 * HOUR);
  // Where no limit is known, any code that never came pauses the platform.
  assert.equal(quotaState(acme, [asked(0), asked(1, "missing")], undefined, T0 + 2 * MIN).open, false);
});

test("a platform with no known limit is open until a code goes missing, then paused for 3 hours", () => {
  assert.deepEqual(quotaState(acme, [0, 1, 2, 3, 4, 5, 6].map((m) => asked(m)), undefined, T0 + 7 * MIN), { open: true });
  const paused = quotaState(acme, [asked(0, "missing")], undefined, T0 + MIN);
  assert.equal(!paused.open && paused.until, T0 + 3 * HOUR);
});

test("a limit is learned from the codes that came before one that didn't, and only ever lowered", () => {
  const before = [asked(0), asked(2, "unknown"), asked(4)];
  const learned = learnLimit(before, asked(5, "missing"), undefined);
  assert.deepEqual(learned && { codes: learned.codes, windowMs: learned.windowMs, source: learned.source }, { codes: 3, windowMs: 65 * MIN, source: "learned" });
  assert.equal(learnLimit(before, asked(5, "missing"), { ...learned!, codes: 2 })!.codes, 2, "never more than one already learned");
  assert.equal(learnLimit([], asked(5, "missing"), undefined), undefined, "a first code missing teaches nothing");
  // Only codes since the last refusal, within the lookback, count.
  assert.equal(learnLimit([asked(0), asked(1, "missing"), asked(200)], asked(201, "missing"), undefined)!.codes, 1);
  assert.equal(learnLimit([asked(0)], asked(7 * 60, "missing"), undefined), undefined);
});

test("the record keeps each address apart, hashed, and learns and applies a platform's limit", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "pq-quota-"));
  try {
    const quotas = new CodeQuotas(() => quotaFile(dir), vault);
    for (const m of [0, 1]) quotas.record(acme, "a@example.com", asked(m));
    assert.equal(quotas.limit(acme), undefined);
    const learned = quotas.record(acme, "a@example.com", asked(2, "missing"));
    assert.equal(learned?.codes, 2);
    assert.equal(quotas.limit(acme)?.codes, 2);
    assert.equal(quotas.state(acme, "a@example.com", T0 + 3 * MIN).open, false, "paused after the refusal");
    // Another address on the same platform: the learned limit applies, its own codes count.
    quotas.record(acme, "b@example.com", asked(10));
    assert.equal(quotas.state(acme, "B@example.com ", T0 + 11 * MIN).open, true, "addresses match in any case and spacing");
    quotas.record(acme, "b@example.com", asked(11));
    assert.equal(quotas.state(acme, "b@example.com", T0 + 12 * MIN).open, false, "2 codes in the learned window");
    assert.equal(quotas.state(acme, "b@example.com", T0 + 76 * MIN).open, true);
    // Shopify's known limit is never replaced by a learned one.
    for (const m of [0, 1, 2]) quotas.record(shopify, "a@example.com", asked(m));
    assert.equal(quotas.record(shopify, "a@example.com", asked(3, "missing")), undefined);
    assert.equal(quotas.limit(shopify)?.codes, 4);
    assert.doesNotMatch(readFileSync(quotaFile(dir), "utf8"), /store-signup|acme|shopify/, "sealed: no site or platform shows");
    const saved = vault.decrypt(readFileSync(quotaFile(dir)));
    assert.doesNotMatch(saved, /example\.com/, "no address is saved, only its hash");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the record drops codes asked for more than a week ago", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "pq-quota-"));
  try {
    const quotas = new CodeQuotas(() => quotaFile(dir), vault);
    quotas.record(acme, "a@example.com", asked(0, "missing"));
    quotas.record(acme, "a@example.com", asked(8 * 24 * 60));
    const data = JSON.parse(vault.decrypt(readFileSync(quotaFile(dir))));
    assert.equal(Object.values<CodeRequest[]>(data.platforms.acme.addresses)[0]!.length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
