// The Offers board: what a prequalification's result page says about its offer (offerTerms.ts),
// how its last check is kept with the site's record and compared with the one before
// (src/shared/offers.ts, ledger.ts), how the board lists it, and that none of it is sent to the
// backend with a site's outcome. The result pages are made up, worded as the sites word theirs.
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { offerTerms } from "../src/main/adapters/offerTerms";
import { redactor } from "../src/main/adapters/redact";
import { prequalResult, reviewMessage, submittedMessage } from "../src/main/adapters/softPull";
import { ApiClient } from "../src/main/api/apiClient";
import { SiteOutcomeService } from "../src/main/api/siteOutcomeService";
import { mergeRecord } from "../src/main/ledger";
import { resultsOf } from "../src/main/phone/snapshot";
import { type Outcome, outcomeOf } from "../src/main/siteOutcomes";
import {
  changeOf, checkOf, expired, filterRows, groupOf, mergeOffers, type OfferCheck, offerRows, offerSiteUrl, type OfferTerms, sortRows, type Stated, TERMS_KEPT, withOffer,
} from "../src/shared/offers";
import type { SiteRecord } from "../src/shared/types";
import { testProfile } from "./profile";

// What a result page states

/** A card issuer's page for one approved card: every term stated once, each on its line. */
const APPROVED = [
  "Congratulations! You're pre-approved for the Northwind Platinum Mastercard.",
  "Credit limit: $3,000",
  "24.99% variable APR",
  "No annual fee",
  "This offer expires on 12/31/2026.",
  "Your credit score has not been impacted.",
].join("\n");

const APPROVED_TERMS: OfferTerms = {
  product: [{ said: "You're pre-approved for the Northwind Platinum Mastercard.", value: "Northwind Platinum Mastercard" }],
  amount: [{ said: "Credit limit: $3,000", value: { low: 3000 } }],
  apr: [{ said: "24.99% variable APR", value: { low: 24.99 } }],
  fee: [{ said: "No annual fee", value: { low: 0 } }],
  expires: [{ said: "This offer expires on 12/31/2026.", value: { date: "2026-12-31" } }],
};

test("a page that states each term keeps each value, with the site's sentence beside it", () => {
  assert.deepEqual(prequalResult(APPROVED, false), { result: "approved", said: "Congratulations!" });
  assert.deepEqual(offerTerms(APPROVED, "approved"), APPROVED_TERMS);
});

test("a page that names a term without stating it keeps the sentence and no value", () => {
  const page = [
    "You're pre-approved!",
    "Your credit limit will be set once you apply.",
    "Your APR will be based on your creditworthiness.",
    "An annual fee may apply. See terms.",
    "This offer expires soon.",
  ].join("\n");
  assert.deepEqual(offerTerms(page, "approved"), {
    amount: [{ said: "Your credit limit will be set once you apply." }],
    apr: [{ said: "Your APR will be based on your creditworthiness." }],
    fee: [{ said: "An annual fee may apply." }],
    expires: [{ said: "This offer expires soon." }],
  });
});

test("a page that says nothing of an offer's terms keeps none, and a page with no offer is never read for them", () => {
  assert.equal(offerTerms("Congratulations! You're pre-approved.\nWe'll email you the next steps.", "approved"), undefined);
  assert.equal(offerTerms(`Unfortunately, we don't have an offer for you at this time.\n${APPROVED}`, "declined"), undefined);
  assert.equal(offerTerms(APPROVED, "no-decision"), undefined);
});

/** One term's sentences, each with the value it states, or undefined where it states none clearly. */
const STATED: Array<[term: keyof OfferTerms, sentence: string, value: unknown]> = [
  // A credit limit or a loan amount.
  ["amount", "Your credit limit is $3,000.00.", { low: 3000 }],
  ["amount", "You're approved for a $500 starting credit line.", { low: 500 }],
  ["amount", "Credit limit up to $5,000", { low: 5000, bound: "up-to" }],
  ["amount", "Credit lines starting at $300", undefined],
  ["amount", "Your line of credit starts at $300", { low: 300, bound: "from" }],
  ["amount", "Loan amount: $1,000 - $5,000", { low: 1000, high: 5000 }],
  ["amount", "You could borrow up to $40,000.", { low: 40000, bound: "up-to" }],
  ["amount", "You're pre-qualified for a $10,000 personal loan.", { low: 10000 }],
  ["amount", "Payments as low as $322.67/mo for a $10,000 loan.", { low: 10000 }],
  ["amount", "Credit limit $500 with a $75 annual fee", { low: 500 }],
  ["amount", "A $200 refundable deposit gives you a $200 credit line.", { low: 200 }],
  // Not clearly one amount: several, one written in a way that isn't read, or a figure of something else.
  ["amount", "Your credit limit could be $500, $750 or $1,000.", null],
  ["amount", "Credit limit from $300 to $5K", null],
  ["amount", "Loan amount of $1.5 million", null],
  ["amount", "You're pre-approved and can earn a $200 bonus.", undefined],
  ["amount", "You're pre-qualified for $50 off your first order.", undefined],
  ["amount", "Earn a $200 bonus after you spend $500 in the first 3 months.", undefined],
  // An APR or interest rate.
  ["apr", "Purchase APR: 24.99%", { low: 24.99 }],
  ["apr", "19.99% - 29.99% variable APR", { low: 19.99, high: 29.99 }],
  ["apr", "APR of 19.99 – 29.99% based on your creditworthiness", { low: 19.99, high: 29.99 }],
  ["apr", "Rates from 8.99% to 35.99% APR.", { low: 8.99, high: 35.99 }],
  ["apr", "APRs between 8.99% and 35.99%", undefined],
  ["apr", "Your APR will be between 8.99% and 35.99%.", { low: 8.99, high: 35.99 }],
  ["apr", "Your rate is 12.99%.", { low: 12.99 }],
  ["apr", "Interest rate as low as 7.49%", { low: 7.49, bound: "from" }],
  // An introductory rate beside the regular one, a fee's or a reward's percentage: no value.
  ["apr", "0% intro APR for 15 months, then 19.99% - 29.99% variable APR.", null],
  ["apr", "0% introductory APR on purchases", null],
  ["apr", "24.99% APR and 1.5% cash back on every purchase", null],
  ["apr", "Your rate is 12.99% with a 5% origination fee.", undefined],
  ["apr", "Get 1.5% cash back on every purchase.", undefined],
  // An annual fee.
  ["fee", "$0 annual fee", { low: 0 }],
  ["fee", "Annual fee: $95", { low: 95 }],
  ["fee", "Annual Fee $75", { low: 75 }],
  ["fee", "There's no annual fee, and your credit limit is $500.", { low: 0 }],
  ["fee", "Annual membership fee of $0 - $99", { low: 0, high: 99 }],
  ["fee", "Annual fee: $75 the first year, then $99.", null],
  ["fee", "Credit limit $500. The annual fee is listed in your terms.", null],
  ["fee", "A $39 late fee may apply.", undefined],
  // When the offer ends.
  ["expires", "Offer valid through January 15, 2027", { date: "2027-01-15" }],
  ["expires", "Your pre-approval expires 2/5/27.", { date: "2027-02-05" }],
  ["expires", "This offer is good until 31 March 2027.", { date: "2027-03-31" }],
  ["expires", "Your pre-qualification is good for 30 days.", { days: 30 }],
  ["expires", "This offer is valid from 12/01/2026 through 12/31/2026.", null],
  ["expires", "Your offer expires on 13/45/2026.", null],
  ["expires", "Rates valid as of 11/12/2026.", undefined],
  ["expires", "Your session expires in 10 minutes.", undefined],
  // The product's name.
  ["product", "You're pre-qualified for the Discover it® Cash Back Credit Card!", "Discover it® Cash Back Credit Card"],
  ["product", "You've been approved for a Northwind Personal Loan of up to $5,000.", "Northwind Personal Loan"],
  ["product", "Northwind Cash Rewards Visa", "Northwind Cash Rewards Visa"],
  ["product", "You're pre-approved for a loan.", undefined],
  ["product", "You're pre-approved for 2 cards.", undefined],
  ["product", "Choose Your Card", undefined],
  ["product", "Credit Card", undefined],
  ["product", "Northwind Platinum Cardholder Agreement", undefined],
];

for (const [term, sentence, value] of STATED) {
  const what = value === undefined ? "says nothing of it" : value === null ? "names it, with no clear value" : `states ${JSON.stringify(value)}`;
  test(`${term}: "${sentence}" ${what}`, () => {
    const got = offerTerms(`Congratulations! You're pre-approved.\n${sentence}`, "approved")?.[term] as Array<Stated<unknown>> | undefined;
    // A sentence may hold a second sentence ("Credit limit $500. The annual fee is..."): the one that names the term is quoted.
    if (value === undefined) assert.equal(got, undefined);
    else if (value === null) assert.deepEqual(got?.map((s) => "value" in s), [false], JSON.stringify(got));
    else assert.deepEqual(got?.map((s) => s.value), [value], JSON.stringify(got));
    for (const stated of got ?? []) assert.ok(sentence.includes(stated.said.replace(/\.\.\.$/, "")), `${stated.said} is the site's own sentence`);
  });
}

test("a page of several offers keeps each value a term states, in the page's order, each once and four at most", () => {
  const page = [
    "Here are your offers",
    "Northwind Cash Rewards Visa", "Credit limit up to $5,000", "19.99% to 29.99% APR", "$0 annual fee",
    "Northwind Secured Mastercard", "Credit limit $500", "28.99% APR", "$39 annual fee",
    "Northwind Travel Visa", "Credit limit $500", "28.99% APR", "$39 annual fee",
  ].join("\n");
  assert.deepEqual(prequalResult(page, false), { result: "offers", said: "Here are your offers" });
  const terms = offerTerms(page, "offers")!;
  assert.deepEqual(terms.product?.map((s) => s.value), ["Northwind Cash Rewards Visa", "Northwind Secured Mastercard", "Northwind Travel Visa"]);
  assert.deepEqual(terms.amount, [{ said: "Credit limit up to $5,000", value: { low: 5000, bound: "up-to" } }, { said: "Credit limit $500", value: { low: 500 } }]);
  assert.deepEqual(terms.apr?.map((s) => s.value), [{ low: 19.99, high: 29.99 }, { low: 28.99 }]);
  assert.deepEqual(terms.fee?.map((s) => s.value), [{ low: 0 }, { low: 39 }]);
  const many = offerTerms(["Here are your offers", ...[1, 2, 3, 4, 5, 6].map((n) => `Credit limit $${n},000`)].join("\n"), "offers")!;
  assert.deepEqual(many.amount?.map((s) => s.value?.low), [1000, 2000, 3000, 4000]);
  assert.equal(many.amount?.length, TERMS_KEPT);
});

test("a long sentence is quoted cut at a word, as a result's sentence is", () => {
  const long = `Your credit limit is $2,500, ${"and we looked at many things about your request to set it ".repeat(4)}`.trim();
  const [amount] = offerTerms(`You're pre-approved.\n${long}`, "approved")!.amount!;
  assert.deepEqual(amount!.value, { low: 2500 });
  assert.ok(amount!.said.length <= 163 && amount!.said.endsWith("..."), amount!.said);
});

test("the page is read with the profile's values taken out: a figure that is one of them is never kept", () => {
  const redact = redactor(testProfile);
  // The site writes the income typed back as the limit, and the date of birth as the offer's day.
  const page = redact("Congratulations! You're pre-approved.\nYour credit limit is $85,000.\nThis offer expires on 01/15/1990.\n24.99% APR");
  assert.ok(!page.includes("85,000") && !page.includes("1990"), page);
  const terms = offerTerms(page, "approved")!;
  assert.deepEqual(terms.amount, [{ said: "Your credit limit is $<annualIncome>." }]);
  assert.deepEqual(terms.expires?.map((s) => "value" in s), [false]);
  assert.deepEqual(terms.apr, [{ said: "24.99% APR", value: { low: 24.99 } }]);
  assert.ok(!JSON.stringify(terms).includes("85"), JSON.stringify(terms));
});

// The last check, kept with the site's record

const run = (at: string, more: Partial<SiteRecord> = {}): SiteRecord => ({ state: "submitted", done: true, reason: "Submitted.", at, ...more });
const T1 = "2026-10-01T10:00:00.000Z";
const T2 = "2026-11-01T10:00:00.000Z";
const T3 = "2026-11-12T10:00:00.000Z";
const T4 = "2026-12-01T10:00:00.000Z";

test("a run that submits a check keeps it as the site's last check, the one before it beside it; a run that submits none keeps the last", () => {
  const first = withOffer(run(T1, { prequal: { result: "declined", said: "Unfortunately, we don't have an offer for you at this time." } }), undefined);
  assert.deepEqual(first.offer, { result: "declined", said: "Unfortunately, we don't have an offer for you at this time.", at: T1 });
  const second = withOffer(run(T2, { prequal: { result: "approved", said: "Congratulations!", terms: APPROVED_TERMS } }), first);
  assert.deepEqual(second.offer, { result: "approved", said: "Congratulations!", at: T2, terms: APPROVED_TERMS, previous: { result: "declined", at: T1 } });
  // The terms are kept once, with the check: the run's own outcome is as it was before the board.
  assert.deepEqual(second.prequal, { result: "approved", said: "Congratulations!" });
  const failed = withOffer({ state: "failed", done: false, reason: "Timed out", at: T3 }, second);
  assert.equal(failed.prequal, undefined);
  assert.deepEqual(failed.offer, second.offer);
  const third = withOffer(run(T4, { prequal: { result: "offers", said: "Here are your offers" } }), failed);
  assert.deepEqual(third.offer, { result: "offers", said: "Here are your offers", at: T4, previous: { result: "approved", at: T2, terms: APPROVED_TERMS } });
});

test("a record from before the board, or from an older app, gives its run's result as its last check", () => {
  const old = run(T1, { prequal: { result: "approved", said: "You're pre-approved" } });
  assert.deepEqual(checkOf(old), { result: "approved", said: "You're pre-approved", at: T1 });
  assert.deepEqual(withOffer({ state: "failed", done: false, reason: "Timed out", at: T2 }, old).offer, { result: "approved", said: "You're pre-approved", at: T1 });
  // An older app on another computer saved a later run over a record with a check: its result is the last, the check kept before it.
  const later = run(T3, { prequal: { result: "declined", said: "" }, offer: { result: "approved", said: "Congratulations!", at: T2, terms: APPROVED_TERMS } });
  assert.deepEqual(checkOf(later), { result: "declined", said: "", at: T3, previous: { result: "approved", at: T2, terms: APPROVED_TERMS } });
  assert.equal(checkOf(run(T1)), undefined);
  assert.equal(checkOf(undefined), undefined);
});

test("a backup's sync keeps the later check of a site run on two computers, and the other as the check before it", () => {
  const here = withOffer(run(T2, { prequal: { result: "approved", said: "Congratulations!", terms: APPROVED_TERMS } }), undefined);
  const there: SiteRecord = { state: "failed", done: false, reason: "Timed out", at: T3 };
  const merged = mergeRecord(here, there);
  assert.equal(merged.state, "failed");
  assert.deepEqual(merged.offer, here.offer);
  const earlier = withOffer(run(T1, { prequal: { result: "declined", said: "" } }), undefined);
  assert.deepEqual(mergeRecord(earlier, here).offer, { ...here.offer, previous: { result: "declined", at: T1 } });
  assert.deepEqual(mergeRecord(here, earlier).offer, { ...here.offer, previous: { result: "declined", at: T1 } });
  assert.deepEqual(mergeOffers(here.offer, here.offer), here.offer);
  assert.equal(mergeRecord(run(T1), run(T2)).offer, undefined);
});

// What changed, and the board's rows

const check = (result: OfferCheck["result"], at: string, terms?: OfferTerms, previous?: OfferCheck["previous"]): OfferCheck => ({ result, said: "", at, ...(terms ? { terms } : {}), ...(previous ? { previous } : {}) });
const termsOf = (limit: number, apr: number, fee = 0): OfferTerms => ({ amount: [{ said: `Credit limit $${limit}`, value: { low: limit } }], apr: [{ said: `${apr}% APR`, value: { low: apr } }], fee: [{ said: `$${fee} annual fee`, value: { low: fee } }] });

test("what changed since the previous check: a new offer, better terms, other terms, no longer offered, or nothing to mark", () => {
  assert.equal(changeOf(check("approved", T2)), undefined);
  assert.equal(changeOf(check("approved", T2, undefined, { result: "declined", at: T1 })), "new");
  assert.equal(changeOf(check("offers", T2, undefined, { result: "no-decision", at: T1 })), "new");
  assert.equal(changeOf(check("declined", T2, undefined, { result: "approved", at: T1 })), "gone");
  assert.equal(changeOf(check("declined", T2, undefined, { result: "declined", at: T1 })), undefined);
  const before = { result: "approved" as const, at: T1, terms: termsOf(500, 24.99, 39) };
  assert.equal(changeOf(check("approved", T2, termsOf(500, 24.99, 39), before)), undefined);
  assert.equal(changeOf(check("approved", T2, termsOf(1000, 24.99, 39), before)), "better");
  assert.equal(changeOf(check("offers", T2, termsOf(500, 19.99, 39), before)), "better");
  assert.equal(changeOf(check("approved", T2, termsOf(500, 24.99, 0), before)), "better");
  assert.equal(changeOf(check("approved", T2, termsOf(300, 24.99, 39), before)), "changed");
  assert.equal(changeOf(check("approved", T2, termsOf(1000, 29.99, 39), before)), "changed");
  // Terms one of the checks didn't state can't be compared.
  assert.equal(changeOf(check("approved", T2, { amount: [{ said: "Your credit limit will be set once you apply." }] }, before)), undefined);
  assert.equal(changeOf(check("approved", T2, termsOf(1000, 19.99, 0), { result: "approved", at: T1 })), undefined);
});

test("an offer is expired once every end its page stated has passed", () => {
  const dated = check("approved", T2, { expires: [{ said: "This offer expires on 12/31/2026.", value: { date: "2026-12-31" } }] });
  assert.equal(expired(dated, new Date(2026, 11, 31, 23, 0).getTime()), false);
  assert.equal(expired(dated, new Date(2027, 0, 1, 1, 0).getTime()), true);
  const days = check("approved", T2, { expires: [{ said: "Your pre-qualification is good for 30 days.", value: { days: 30 } }] });
  assert.equal(expired(days, Date.parse(T2) + 29 * 86_400_000), false);
  assert.equal(expired(days, Date.parse(T2) + 31 * 86_400_000), true);
  assert.equal(expired(check("approved", T2, { expires: [{ said: "This offer expires soon." }] }), Date.parse(T4)), false);
  assert.equal(expired(check("approved", T2), Date.parse(T4)), false);
});

const SITES = ["Aster Bank", "Birch Card", "Cedar Loans", "Dune Credit", "Elm Finance", "Fern Card", "Grove Bank", "Heath Loans"].map((name) => ({ id: name.toLowerCase().replace(" ", "-"), name, domain: `${name.split(" ")[0]!.toLowerCase()}.example.com` }));
const RECORDS: Record<string, SiteRecord> = {
  // An offer where its previous check showed none.
  "aster-bank": withOffer(run(T3, { prequal: { result: "approved", said: "Congratulations!", terms: termsOf(3000, 24.99) } }), run(T1, { prequal: { result: "declined", said: "" } })),
  // Offers, better than before.
  "birch-card": withOffer(run(T2, { prequal: { result: "offers", said: "Here are your offers", terms: termsOf(1000, 19.99, 39) } }), run(T1, { prequal: { result: "offers", said: "", terms: termsOf(500, 19.99, 39) } })),
  // No offer where there was one.
  "cedar-loans": withOffer(run(T3, { prequal: { result: "declined", said: "Unfortunately, we don't have an offer for you at this time." } }), run(T1, { prequal: { result: "approved", said: "" } })),
  // Under Needs you, never checked.
  "dune-credit": { state: "parked", done: false, reason: "Filled up to its final step but not submitted, as it mentions a hard inquiry.", at: T2, need: "review" },
  // An offer its last check showed, though a later run failed.
  "fern-card": withOffer({ state: "failed", done: false, reason: "Timed out", at: T4 }, run(T2, { prequal: { result: "approved", said: "You're pre-approved", terms: termsOf(5000, 29.99, 95) } })),
  // Failed, never checked.
  "grove-bank": { state: "failed", done: false, reason: "Timed out", at: T2 },
  // No offer at its last check, and its later run needs the user.
  "heath-loans": withOffer({ state: "parked", done: false, reason: "The site shows a bot check.", at: T4, need: "bot-check" }, run(T1, { prequal: { result: "declined", said: "" } })),
};
const rows = () => offerRows(SITES, (id) => RECORDS[id], Date.parse("2026-12-18T12:00:00.000Z"));
const byName = (a: string, b: string) => a.localeCompare(b);

test("the board lists each site once: offers first, then no offer, needs you, and not checked yet", () => {
  assert.equal(groupOf(undefined), "not-checked");
  const all = rows();
  assert.equal(all.length, SITES.length);
  assert.deepEqual(sortRows(all, "name", byName).map((row) => [row.name, row.group, row.change ?? ""]), [
    ["Aster Bank", "offers", "new"],
    ["Birch Card", "offers", "better"],
    ["Fern Card", "offers", ""],
    ["Cedar Loans", "none", "gone"],
    ["Dune Credit", "needs", ""],
    ["Heath Loans", "needs", ""],
    ["Elm Finance", "not-checked", ""],
    ["Grove Bank", "not-checked", ""],
  ]);
  // A site with an offer shows the check that found it, with its day, whatever a later run did.
  const fern = all.find((row) => row.id === "fern-card")!;
  assert.equal(fern.check?.at, T2);
  assert.equal(fern.record?.state, "failed");
  // One with no check to show carries none.
  assert.equal(all.find((row) => row.id === "heath-loans")!.check, undefined);
});

test("the board sorts within its groups, a site that states no such term after those that do, and filters by group, by change and by name", () => {
  const all = rows();
  const names = (list: ReturnType<typeof rows>) => list.map((row) => row.name);
  assert.deepEqual(names(sortRows(all, "amount", byName)).slice(0, 3), ["Fern Card", "Aster Bank", "Birch Card"]);
  assert.deepEqual(names(sortRows(all, "apr", byName)).slice(0, 3), ["Birch Card", "Aster Bank", "Fern Card"]);
  assert.deepEqual(names(sortRows(all, "fee", byName)).slice(0, 3), ["Aster Bank", "Birch Card", "Fern Card"]);
  assert.deepEqual(names(sortRows(all, "checked", byName)), ["Aster Bank", "Birch Card", "Fern Card", "Cedar Loans", "Heath Loans", "Dune Credit", "Grove Bank", "Elm Finance"]);
  assert.deepEqual(names(filterRows(all, "offers", "")), ["Aster Bank", "Birch Card", "Fern Card"]);
  assert.deepEqual(names(filterRows(all, "changed", "")), ["Aster Bank", "Birch Card", "Cedar Loans"]);
  assert.deepEqual(names(filterRows(all, "not-checked", "")), ["Elm Finance", "Grove Bank"]);
  assert.deepEqual(names(filterRows(all, "all", "card")), ["Birch Card", "Fern Card"]);
  assert.deepEqual(names(filterRows(all, "all", "dune.example")), ["Dune Credit"]);
  assert.deepEqual(names(filterRows(all, "none", "card")), []);
});

test("the board with a hundred sites lists each once, in its groups' order", () => {
  const sites = Array.from({ length: 100 }, (_, i) => ({ id: `site-${i}`, name: `Site ${String(i).padStart(3, "0")}`, domain: `site${i}.example.com` }));
  const records = (id: string): SiteRecord | undefined => {
    const n = Number(id.slice(5));
    if (n % 4 === 0) return withOffer(run(T2, { prequal: { result: "approved", said: "Congratulations!", terms: termsOf(1000 + n, 20, 0) } }), undefined);
    if (n % 4 === 1) return withOffer(run(T2, { prequal: { result: "declined", said: "" } }), undefined);
    return n % 4 === 2 ? { state: "parked", done: false, reason: "The site shows a bot check.", at: T2, need: "bot-check" } : undefined;
  };
  const sorted = sortRows(offerRows(sites, records, Date.parse(T4)), "amount", byName);
  assert.equal(new Set(sorted.map((row) => row.id)).size, 100);
  assert.deepEqual(sorted.map((row) => row.group).filter((group, i, groups) => group !== groups[i - 1]), ["offers", "none", "needs", "not-checked"]);
  assert.equal(sorted[0]!.name, "Site 096");
});

test("the board's action opens a prequalification's own page from its file, and nothing else", () => {
  const sites = [
    { id: "aster-bank", startUrl: "https://www.aster.example.com/prequalify" },
    { id: "birch-card", kind: "prequal", startUrl: "https://birch.example.com/see-if-you-prequalify?source=app" },
    { id: "birch-card-apply", kind: "hardpull", startUrl: "https://birch.example.com/apply" },
    { id: "cedar-signup", kind: "signup", startUrl: "https://cedar.example.com/register" },
    { id: "dune-credit", startUrl: "http://dune.example.com/prequalify" },
    { id: "elm-finance", startUrl: "not a link" },
  ];
  assert.equal(offerSiteUrl(sites, "aster-bank"), "https://www.aster.example.com/prequalify");
  assert.equal(offerSiteUrl(sites, "birch-card"), "https://birch.example.com/see-if-you-prequalify?source=app");
  // Never an application, a sign-up, a page that isn't https, a site there isn't, or a link passed in its place.
  for (const id of ["birch-card-apply", "cedar-signup", "dune-credit", "elm-finance", "nowhere", "https://evil.example.com/", "", null, 7, { id: "aster-bank" }]) assert.equal(offerSiteUrl(sites, id), null, JSON.stringify(id));
});

// Nothing of it leaves the computer

test("offer details are never sent with a site's outcome: the backend gets the kind, the category and a scrubbed reason, as before", async () => {
  const seen: string[] = [];
  const server: Server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk: Buffer) => (body += chunk.toString()));
    req.on("end", () => {
      seen.push(body);
      res.writeHead(202, { "content-type": "application/json" });
      res.end(JSON.stringify({ accepted: 1 }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const api = new ApiClient({ baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, token: async () => "token", retryDelayMs: 1 });
    const outcomes = new SiteOutcomeService(api, { signedIn: () => true, allowed: () => true, app: { version: "1.4.0", platform: "darwin" }, context: () => ({ secrets: [], home: "/Users/zelinda" }), batchMs: 60_000 });
    const said = "You're pre-approved for the Northwind Platinum Mastercard with a $3,000 credit limit at 24.99% APR.";
    const outcome = { result: "approved" as const, said, terms: APPROVED_TERMS };
    // The run's message says the same with the terms as without them.
    const message = submittedMessage("Checking won't affect your credit score.", outcome);
    assert.equal(message, submittedMessage("Checking won't affect your credit score.", { result: "approved", said }));
    // The site's record, as the ledger keeps it, with its last check and the one before.
    const record = withOffer(run(T3, { reason: message, prequal: outcome }), run(T1, { prequal: { result: "approved", said, terms: termsOf(1750, 26.99, 95) } }));
    assert.deepEqual(record.offer?.terms, APPROVED_TERMS);
    // As the run ended (done), and the worst a later change could do: the whole record handed over
    // with the outcome, and the run's message sent as a reason.
    const made = outcomeOf({ state: "done", reason: message })!;
    assert.deepEqual(made, { kind: "made" });
    outcomes.add("northwind-card", "20261212T120000Z-3fa9c2b41d07", false, made);
    outcomes.add("northwind-card", "20261212T120000Z-3fa9c2b41d07", false, { ...record, ...made } as Outcome);
    outcomes.add("northwind-card", "20261212T120000Z-3fa9c2b41d07", false, { ...record, ...outcomeOf({ state: "failed", reason: message })! } as Outcome);
    outcomes.add("northwind-card", "20261212T120000Z-3fa9c2b41d07", false, outcomeOf({ state: "needs-user", reason: reviewMessage({ submit: false, wording: said, why: "it mentions a hard inquiry" }) })!);
    await outcomes.flush();
    assert.equal(seen.length, 1);
    const sent = seen[0]!;
    for (const value of ["Northwind", "Platinum", "Mastercard", "3,000", "3000", "1750", "24.99", "26.99", "2026-12-31", "12/31", "annual fee", "credit limit", "Credit limit", "expires", "offer", "terms", "prequal", "previous", "Congratulations"]) {
      assert.ok(!sent.includes(value), `${value} sent: ${sent}`);
    }
    const body = JSON.parse(sent) as { outcomes: Array<Record<string, unknown>> };
    assert.equal(body.outcomes.length, 4);
    for (const one of body.outcomes) for (const key of Object.keys(one)) assert.ok(["siteId", "catalog", "kind", "category", "reason"].includes(key), `${key} sent: ${sent}`);
    assert.deepEqual(body.outcomes[0], { siteId: "northwind-card", catalog: "20261212T120000Z-3fa9c2b41d07", kind: "made" });
    // The record's own reason went with the second: what the page said is taken out of it, as of any reason.
    assert.equal(body.outcomes[1]!.reason, 'Submitted, as its page says "…" Approved: "…"');
    assert.equal(body.outcomes[2]!.reason, body.outcomes[1]!.reason);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("the phone is told a prequalification's result as before: its outcome and the site's sentence, never the terms or the check before", () => {
  const record = withOffer(run(T3, { prequal: { result: "approved", said: "Congratulations!", terms: APPROVED_TERMS } }), run(T1, { prequal: { result: "declined", said: "" } }));
  const told = resultsOf({ "northwind-card": record }, [{ id: "northwind-card", name: "Northwind Card", kind: "prequal" }]);
  assert.deepEqual(told, [{ site: "Northwind Card", kind: "prequal", at: T3, outcome: "Approved", said: "Congratulations!", tone: "good" }]);
});
