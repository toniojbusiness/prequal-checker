// Welcome offers (src/main/welcomeOffers.ts): what a store's email states of its offer
// (gmail/welcome.ts), which stores' emails are read and when, against a stand-in for Gmail
// (fakeGoogle.ts), how the offers are kept, sealed, with each site's record, and that nothing of
// them, nor how many there are, leaves the computer, in a backup either. Every email, store and person is made up.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import type { Adapter } from "../src/main/adapters/types";
import { ApiClient } from "../src/main/api/apiClient";
import { SiteOutcomeService } from "../src/main/api/siteOutcomeService";
import { newBackupKey, openBackup, sealBackup } from "../src/main/backup";
import type { GmailMessage } from "../src/main/gmail/extract";
import { copyGmailClient, forgetGmail, gmailConnection, saveGmailClient, welcomeMessages, wholeMessage } from "../src/main/gmail/gmail";
import { mayHoldOffer, offerIn } from "../src/main/gmail/welcome";
import { ledgerFile, savedLedger, SiteLedger } from "../src/main/ledger";
import { openMoveFile, sealMoveFile } from "../src/main/moveFile";
import { resultsOf } from "../src/main/phone/snapshot";
import { loadProfile, saveProfile } from "../src/main/profile";
import { addProfile, importProfiles, openProfiles, profileDir, profileId, profileVault, switchProfile, syncedProfiles, type Vault } from "../src/main/profiles";
import { scrub } from "../src/main/report";
import { type Outcome, outcomeOf } from "../src/main/siteOutcomes";
import { FRESH_MS, MESSAGES_PER_STORE, readWelcomeAgain, storeUrl, welcomeFile, WelcomeOffers, welcomeStores, WINDOW_MS } from "../src/main/welcomeOffers";
import type { Category } from "../src/shared/categories";
import type { ProfileInput, SiteRecord, WelcomeOffersView } from "../src/shared/types";
import { byEnd, markWelcome, mergeWelcome, type WelcomeOffer, welcomeGroup } from "../src/shared/welcomeOffers";
import { FakeGoogle } from "./fakeGoogle";
import { testProfile } from "./profile";

/** When the made-up emails arrive: noon on December 30, 2026, in the computer's time. */
const ARRIVED = new Date(2026, 11, 30, 12).getTime();
const read = (subject: string, text: string, html = "") => offerIn({ subject, text, html }, ARRIVED);

// What an email states

test("a welcome email's discount, code and last day are kept as it states them, each with its sentence", () => {
  assert.deepEqual(read("Welcome to Fernleaf!", "Thanks for joining us.\nEnjoy 15% off your first order with code FERN15 at checkout.\nOffer expires January 14, 2027.\nUnsubscribe"), {
    discount: "15% off your first order",
    said: "Enjoy 15% off your first order with code FERN15 at checkout.",
    code: "FERN15",
    ends: "2027-01-14",
    endsSaid: "Offer expires January 14, 2027.",
  });
});

test("an offer laid out in boxes, or told by a picture's description, reads as the email shows it", () => {
  const boxes = `<html><head><style>.a{color:red}</style></head><body><h1>Welcome!</h1><table><tr><td><b>20</b>%</td></tr><tr><td>OFF</td></tr><tr><td>YOUR FIRST ORDER</td></tr></table><p>Use code:</p><div><strong>HELLO-20</strong></div><p>Valid for 30 days.</p></body></html>`;
  assert.deepEqual(read("You're in", "", boxes), { discount: "20 % OFF YOUR FIRST ORDER", said: "20 % OFF YOUR FIRST ORDER", code: "HELLO-20", ends: "2027-01-29", endsSaid: "Valid for 30 days." });
  const picture = `<p>Welcome to Birch &amp; Co.</p><img src="https://img.example/a.png" alt="$10 off your first purchase of $50 or more. Code: BIRCH10">`;
  assert.deepEqual(read("Hello from Birch", "View this email in your browser", picture), { discount: "$10 off your first purchase of $50 or more", said: "$10 off your first purchase of $50 or more.", code: "BIRCH10" });
});

test("each way stores word a welcome discount is read in the email's own words", () => {
  const worded: Array<[string, string]> = [
    ["Save 10% on your first order", "Save 10% on your first order"],
    ["Here's a $5 welcome coupon for joining.", "$5 welcome coupon for joining"],
    ["Get free shipping on your first order!", "free shipping on your first order"],
    ["New members get up to 25% off one item.", "up to 25% off one item"],
    ["As a new customer, buy one get one free on any sandwich.", "buy one get one free on any sandwich"],
    ["Thanks for signing up! Enjoy a free small coffee on your next visit.", "a free small coffee on your next visit"],
    ["Take an extra 20% off your first purchase when you shop online.", "an extra 20% off your first purchase"],
  ];
  for (const [line, discount] of worded) assert.equal(read("Hello", line)?.discount, discount, line);
  // Said by the subject alone.
  assert.deepEqual(read("Welcome! Here's 15% off", "Shop now"), { discount: "15% off", said: "Welcome! Here's 15% off" });
});

test("an email that states no welcome discount gives none", () => {
  for (const [subject, text] of [
    ["Welcome to Fernleaf", "Your account is ready. Sign in to see your favorites."],
    ["Our winter sale is on", "Up to 50% off sitewide, today only."],
    ["Welcome to Fernleaf", "Shop the sale: up to 70% off select styles."],
    ["New arrivals", "20% off all boots this week."],
    ["Welcome to Fernleaf Rewards", "Earn 1 point per $1. Get a $5 reward for every 100 points."],
    ["Welcome to Fernleaf", "Refer a friend and you both get $10 off."],
    ["Welcome to Fernleaf", "Free shipping on all orders over $75."],
    ["Welcome", "10% to 15% off your first order, depending on the item."],
    ["Welcome", ""],
  ] as const) assert.equal(read(subject, text), null, `${subject}: ${text}`);
});

test("a code is kept only where the email clearly gives one: never a word, a verification code, or one of two", () => {
  const code = (text: string, subject = "Welcome") => read(subject, `Enjoy 15% off your first order.\n${text}`)?.code;
  // Stated.
  assert.equal(code("Use code WELCOME at checkout."), "WELCOME");
  assert.equal(code("Your promo code is Hello15"), "Hello15");
  assert.equal(code("PROMO CODE: 48213377"), "48213377");
  assert.equal(code("Enter FERN-8KD2-Q7 at checkout."), "FERN-8KD2-Q7");
  assert.equal(code("Use this code at checkout:\nXK4-99TT"), "XK4-99TT");
  assert.equal(code("SAVE15NOW is your welcome code"), "SAVE15NOW");
  assert.equal(code("Use code FERN15. Don't forget: code FERN15."), "FERN15");
  // Not stated, or not clearly.
  for (const text of [
    "No code needed.", "USE CODE BELOW", "Use your code at checkout", "ENTER CODE AT CHECKOUT\nSHOP NOW", "Use this code at checkout.\nWOMEN", "Your verification code is 482913.",
    "Your code: 482913", "ZIP code 60601", "Scan the QR code 88AB12 in store", "Your member code is AB12345", "Share code FRIEND10 with friends",
    "Use code FERN15 online.\nUse code STORE15 in stores.", "Get 30% off boots with code BOOTS30.", "Use code welcome",
  ]) assert.equal(code(text), undefined, text);
  // Of two codes, the one in the discount's own sentence is the offer's.
  assert.equal(read("Welcome", "Enjoy 15% off your first order with code FERN15.\nFree gift wrap with code WRAP1.")?.code, "FERN15");
});

test("a last day is kept only where the email clearly states one: never a sale's, an unclear one, or one already past", () => {
  const ends = (text: string) => read("Welcome", `Enjoy 15% off your first order with code FERN15.\n${text}`)?.ends;
  for (const [text, day] of [
    ["Expires 1/14/2027.", "2027-01-14"],
    ["Offer valid 12/30/2026 - 1/31/2027.", "2027-01-31"],
    ["Offer valid December 30, 2026 through January 31, 2027.", "2027-01-31"],
    ["This code expires January 14.", "2027-01-14"],
    ["Use it by 1/14.", "2027-01-14"],
    ["Your code expires in 7 days.", "2027-01-06"],
    ["Offer ends in 48 hours. Valid for 2 weeks.", undefined],
    ["Valid within 2 weeks.", "2027-01-13"],
    ["Redeem within 2 weeks.", "2027-01-13"],
  ] as const) assert.equal(ends(text), day, text);
  for (const text of [
    "Our sale ends January 3, 2027.", "Prices as of 1/2/2027.", "This link expires in 24 hours.", "Points expire 1/31/2027.", "Expires 30 days after your first purchase.", "Offer expires soon.",
    "Offer expires 11/30/2026.", "Use by January 14, 2027 or January 21, 2027.", "Offer expires 2/30/2027.", "Use before January 14, 2027.", "Offer expires October 3.",
    "Offer expires 1/14/2027.\nOffer expires 1/21/2027.",
  ]) assert.equal(ends(text), undefined, text);
});

test("only an email whose subject may be an offer's is opened: never one about the account, a code, an order or money, nor Spam or Trash", () => {
  const head = (subject: string, labelIds = ["INBOX", "CATEGORY_PROMOTIONS"]): GmailMessage => ({ id: "m", labelIds, payload: { headers: [{ name: "Subject", value: subject }] } });
  for (const subject of ["Welcome to Fernleaf", "Here's 15% off your first order", "Your welcome code: 15% off", "Don't forget your 15% off", "Free shipping, just for you", ""]) assert.ok(mayHoldOffer(head(subject)), subject);
  for (const subject of [
    "Your verification code is 482913", "482913 is your code", "Reset your password", "New sign-in to your account", "Please confirm your email", "Your order has shipped", "Order #1234", "Your receipt from Fernleaf",
    "Your payment was received", "Your January statement", "Your application was approved", "Your reservation is booked", "We updated our privacy policy",
  ]) assert.ok(!mayHoldOffer(head(subject)), subject);
  for (const label of ["SPAM", "TRASH", "SENT", "DRAFT"]) assert.ok(!mayHoldOffer(head("Here's 15% off your first order", [label])), label);
});

// Which stores, and when

const signup = (id: string, over: Partial<Adapter> = {}): Adapter => ({ id: `${id}-signup`, name: id[0]!.toUpperCase() + id.slice(1), kind: "signup", startUrl: `https://www.${id}.example/account/register`, allowedDomains: [`${id}.example`], ...over }) as unknown as Adapter;
const made = (at: string, over: Partial<SiteRecord> = {}): SiteRecord => ({ state: "submitted", done: true, reason: "Sign-up sent.", at, account: "created", ...over });
const SIGNED_UP = new Date(2026, 11, 29, 9).toISOString();

test("the stores read are those a run made an account at, each by senders of its own, from the sign-up on for 14 days", () => {
  const adapters = [
    signup("fernleaf"), signup("birch", { allowedDomains: ["birch.example", "parent.example"] }), signup("aster", { allowedDomains: ["parent.example"] }), signup("cedar"), signup("elm"), signup("clinic"), signup("bank"),
    { ...signup("dune"), id: "dune-prequal", kind: "prequal" } as unknown as Adapter,
  ];
  const categoryOf = (a: Adapter): Category => (a.id === "clinic-signup" ? "health" : a.id === "bank-signup" ? "finance" : "retail-general");
  const ended = new Date(Date.parse(SIGNED_UP) + 3 * 60_000).toISOString();
  const records: Record<string, SiteRecord> = {
    "fernleaf-signup": made(ended, { signedUpAt: SIGNED_UP }), "birch-signup": made(ended), "aster-signup": made(ended), "cedar-signup": made(ended, { account: "existing" }),
    "clinic-signup": made(ended), "bank-signup": made(ended), "dune-prequal": made(ended),
  };
  const since = Date.parse(SIGNED_UP);
  const before = Date.parse(ended) - 30 * 60_000;
  assert.deepEqual(welcomeStores(adapters, records, categoryOf), [
    // parent.example is two stores': it says nothing of whose offer it is, so Aster, which has no other, isn't read.
    { id: "birch-signup", name: "Birch", senders: ["birch.example"], since: before, until: before + WINDOW_MS },
    { id: "fernleaf-signup", name: "Fernleaf", senders: ["fernleaf.example"], since, until: since + WINDOW_MS },
  ]);
  assert.equal(WINDOW_MS, 14 * 24 * 60 * 60_000, "as the privacy policy says");
});

test("Open store opens the store's own home page from its file, never a link from an email or another kind of site", () => {
  const adapters = [
    signup("fernleaf"), signup("plain", { startUrl: "http://plain.example/join" }), signup("one", { startUrl: "https://shared.example/one/join" }), signup("two", { startUrl: "https://shared.example/two/join" }),
    { ...signup("dune"), id: "dune-prequal", kind: "prequal" } as unknown as Adapter,
  ];
  assert.equal(storeUrl(adapters, "fernleaf-signup"), "https://www.fernleaf.example/");
  assert.equal(storeUrl(adapters, "one-signup"), "https://shared.example/one/join", "a host two stores share has no home page of its own");
  for (const id of ["plain-signup", "dune-prequal", "nowhere", "https://evil.example/", null, 7]) assert.equal(storeUrl(adapters, id), null, String(id));
});

// The whole, with a stand-in for Gmail

const vault: Vault = {
  encrypt: (text) => Buffer.from(`enc:${Buffer.from(text).toString("base64")}`),
  decrypt: (data) => Buffer.from(data.toString().slice(4), "base64").toString(),
};
const CLIENT = "123456789012-oneprofile.apps.googleusercontent.com";
const SECRET = "GOCSPX-one-app-for-every-profile";
const ANN = "ann.quarrington@gmail.com";
const BEA = "bea.quarrington@gmail.com";
const ADAPTERS = [signup("fernleaf"), signup("birch"), signup("cedar")];
const DAY = 24 * 60 * 60_000;

function details(firstName: string, email: string): ProfileInput {
  const { siteQuestions: _q, siteQuestionsListed: _l, ...rest } = testProfile;
  return { ...rest, firstName, email, siteAnswers: [] };
}

let google: FakeGoogle;
let root = "";
let ann = "";
let bea = "";
let ledger: SiteLedger;
let clock = 0;
let agreed = true;
let views: WelcomeOffersView[] = [];
let welcome: WelcomeOffers;
/** Everything the app's processes print: a problem report carries the logs. */
let printed: string[] = [];
const consoles = { log: console.log, error: console.error, warn: console.warn };

/** Connects the profile in use's Gmail, as a finished sign-in leaves it saved. */
async function connected(account: string): Promise<void> {
  const file = path.join(profileDir(), "gmail.bin");
  const stored = JSON.parse(vault.decrypt(readFileSync(file))) as Record<string, string>;
  const { writeFileSync } = await import("node:fs");
  writeFileSync(file, vault.encrypt(JSON.stringify({ ...stored, refreshToken: google.grant(account, CLIENT), account })));
}

beforeEach(async () => {
  printed = [];
  for (const level of ["log", "error", "warn"] as const) console[level] = (...args: unknown[]) => void printed.push(args.map((a) => (a instanceof Error ? `${a.stack}` : String(a))).join(" "));
  google = new FakeGoogle();
  google.addClient(CLIENT, SECRET, [ANN, BEA]);
  google.addAccount(ANN);
  google.addAccount(BEA);
  google.install();
  root = mkdtempSync(path.join(tmpdir(), "pq-welcome-"));
  openProfiles(root, vault, "account-sam");
  ann = profileId();
  await saveProfile(details("Ann", ANN));
  await saveGmailClient(CLIENT, SECRET);
  addProfile("Bea", false, copyGmailClient);
  bea = profileId();
  await saveProfile(details("Bea", BEA));
  switchProfile(ann);
  await connected(ANN);
  ledger = new SiteLedger(false, profileDir);
  clock = Date.parse(SIGNED_UP) + 2 * DAY;
  agreed = true;
  views = [];
  welcome = new WelcomeOffers({
    file: () => welcomeFile(profileDir()),
    vault: profileVault,
    agreed: () => agreed,
    gmail: async () => {
      const { connected: on, account, address, mismatch } = await gmailConnection();
      return on ? { account: account!, address, mismatch } : null;
    },
    stores: async () => {
      const { email } = (await loadProfile())!;
      return { stores: welcomeStores(ADAPTERS, ledger.records(email), () => "retail-general"), add: (site, offers) => ledger.addWelcome(email, site, offers) };
    },
    offers: async () => Object.fromEntries(Object.entries(ledger.records((await loadProfile())!.email)).flatMap(([id, { welcome: offers }]) => (offers ? [[id, offers]] : []))),
    setMark: async (site, id, mark) => ledger.markWelcome((await loadProfile())!.email, site, id, mark),
    listed: (site) => storeUrl(ADAPTERS, site) !== null,
    deps: { messages: (senders, since, until, signal) => welcomeMessages(senders, since, until, MESSAGES_PER_STORE, signal), message: wholeMessage, now: () => clock },
    publish: (view) => views.push(view),
    warn: (message) => void printed.push(message),
  });
});

afterEach(() => {
  Object.assign(console, consoles);
  welcome.stop();
  forgetGmail();
  google.uninstall();
  rmSync(root, { recursive: true, force: true });
});

/** Waits for the check going on to end. */
async function checked(): Promise<WelcomeOffersView> {
  for (let i = 0; i < 400; i++) {
    const view = await welcome.view();
    if (!view.checking) return view;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("The check didn't end");
}

const at = (days: number, hours = 0) => Date.parse(SIGNED_UP) + days * DAY + hours * 60 * 60_000;
const FERN = "Fernleaf <hello@email.fernleaf.example>";

/** Ann signed up at Fernleaf and Birch; Cedar had her account already. Their emails, and others'. */
function annsMail(): void {
  ledger.record(ANN, "fernleaf-signup", made(new Date(at(0, 0.1)).toISOString(), { signedUpAt: SIGNED_UP }));
  ledger.record(ANN, "birch-signup", made(new Date(at(0, 0.1)).toISOString(), { signedUpAt: SIGNED_UP }));
  ledger.record(ANN, "cedar-signup", made(new Date(at(0, 0.1)).toISOString(), { account: "existing" }));
  google.deliver(ANN, FERN, "Welcome back: 40% off your first order", "40% off your first order with code OLD40.", at(-3));
  google.deliver(ANN, FERN, "Welcome to Fernleaf", "Enjoy 15% off your first order with code FERN15.\nOffer expires January 14, 2027.", at(0, 1));
  google.deliver(ANN, FERN, "Your order has shipped", "As a welcome, 60% off your first order with code SHIP60.", at(0, 2));
  google.deliver(ANN, "Birch <news@birch.example>", "Hello from Birch", "Thanks for joining. Here's $10 off your first purchase.", at(1));
  google.deliver(ANN, "Cedar <hi@cedar.example>", "Welcome", "25% off your first order with code CEDAR25.", at(1));
  google.deliver(ANN, "Stranger <hi@stranger.example>", "Welcome", "35% off your first order with code STRANGE35.", at(1));
  google.deliver(ANN, FERN, "Welcome back", "50% off your first order with code LATE50.", at(20));
}

test("off until turned on, and nothing is read meanwhile; turned on, it reads the stores' emails after their sign-ups alone", async () => {
  annsMail();
  assert.deepEqual(await welcome.view(), { agreed: true, on: false, connected: true, elsewhere: null, checking: null, last: null, offers: [] });
  await welcome.check(false);
  await assert.rejects(welcome.check(true), /Turn on Welcome offers first/);
  assert.deepEqual([google.queries, google.fetched], [[], []]);

  clock = at(30);
  await welcome.set(true);
  const view = await checked();
  assert.deepEqual(view.offers.map(({ id: _, ...offer }) => offer), [
    { site: "fernleaf-signup", listed: true, store: "Fernleaf", discount: "15% off your first order", said: "Enjoy 15% off your first order with code FERN15.", code: "FERN15", ends: "2027-01-14", endsSaid: "Offer expires January 14, 2027.", at: new Date(at(0, 1)).toISOString() },
    { site: "birch-signup", listed: true, store: "Birch", discount: "$10 off your first purchase", said: "Here's $10 off your first purchase.", at: new Date(at(1)).toISOString() },
  ]);
  // Gmail was asked for those two stores' email alone, from the sign-up for 14 days.
  const until = Math.ceil((Date.parse(SIGNED_UP) + WINDOW_MS) / 1000);
  const since = Math.floor(Date.parse(SIGNED_UP) / 1000) - 60;
  assert.deepEqual(google.queries.sort(), [`from:birch.example after:${since} before:${until}`, `from:fernleaf.example after:${since} before:${until}`]);
  // The shipped order's text was never fetched: its subject alone.
  const ids = new Map(google.mailboxes.get(ANN)!.map((m) => [m.payload!.headers!.find((h) => h.name === "Subject")!.value, m.id]));
  assert.ok(google.fetched.includes(`${ids.get("Your order has shipped")} metadata`));
  assert.ok(!google.fetched.includes(`${ids.get("Your order has shipped")} full`));
  for (const subject of ["Welcome back: 40% off your first order", "Welcome", "Welcome back"]) assert.ok(!google.fetched.some((f) => f.startsWith(`${ids.get(subject)} `)), subject);
  assert.deepEqual(google.searches, [ANN, ANN]);
});

test("a later check reads only what came since, a store's days once past never again, and the list opened within the hour reads nothing", async () => {
  annsMail();
  await welcome.set(true);
  await checked();
  const asked = google.queries.length;
  clock += FRESH_MS - 1000;
  await welcome.check(false);
  assert.equal(google.queries.length, asked, "checked within the hour");
  // A reminder of the same offer is the same offer; a new one is another.
  google.deliver(ANN, FERN, "Don't forget your welcome offer", "15% off your first order with code FERN15.", at(3));
  google.deliver(ANN, FERN, "A welcome gift", "Free shipping on your first order with code SHIPFREE.", at(4));
  clock = at(5);
  await welcome.check(false);
  const later = await checked();
  assert.deepEqual(later.offers.filter((o) => o.site === "fernleaf-signup").map((o) => o.code), ["FERN15", "SHIPFREE"]);
  assert.match(google.queries.at(-1)!, new RegExp(`after:${Math.floor((at(2) - 10 * 60_000) / 1000) - 60} `));
  clock = at(40);
  await welcome.check(true);
  await checked();
  const done = google.queries.length;
  await welcome.check(true);
  await checked();
  assert.equal(google.queries.length, done, "both stores' 14 days are read");
});

test("it can't be turned on before the privacy policy that says what it reads is accepted, and with no Gmail connected it reads nothing", async () => {
  annsMail();
  agreed = false;
  await assert.rejects(welcome.set(true), /accept the new Privacy Policy/);
  assert.equal((await welcome.view()).on, false);
  agreed = true;
  switchProfile(bea);
  const on = await welcome.set(true);
  assert.deepEqual([on.on, on.connected, on.checking, on.offers], [true, false, null, []]);
  await assert.rejects(welcome.check(true), /Connect Gmail first/);
  assert.deepEqual(google.queries, []);
  // Each profile has its own: Ann's is still off.
  switchProfile(ann);
  assert.equal((await welcome.view()).on, false);
});

test("a check ended as the profile changes writes nothing to the next one, and turning it off ends it, keeping what was found", async () => {
  annsMail();
  const answer = globalThis.fetch;
  let release = () => undefined as void;
  const held = new Promise<void>((resolve) => (release = resolve));
  globalThis.fetch = (async (...args: Parameters<typeof fetch>) => {
    if (String(args[0]).includes("format=full")) await held;
    return answer(...args);
  }) as typeof fetch;
  await welcome.set(true);
  await new Promise((resolve) => setTimeout(resolve, 30));
  switchProfile(bea);
  welcome.stop();
  release();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(savedLedger(profileDir(), false), null, "Bea's ledger isn't written");
  assert.equal((await welcome.view()).last, null);
  switchProfile(ann);
  assert.deepEqual((await welcome.view()).offers, []);
  globalThis.fetch = answer;
  await welcome.check(true);
  assert.equal((await checked()).offers.length, 2);
  const off = await welcome.set(false);
  assert.deepEqual([off.on, off.offers.length], [false, 2]);
});

test("the offers, the setting and the marks are sealed on the computer, and stay through the site's later runs", async () => {
  annsMail();
  await welcome.set(true);
  const { offers } = await checked();
  const fern = offers.find((o) => o.site === "fernleaf-signup")!;
  await welcome.setMark("fernleaf-signup", fern.id, { used: true });
  ledger.record(ANN, "fernleaf-signup", { state: "failed", done: false, reason: "Timed out", at: new Date(at(6)).toISOString() });
  const record = ledger.records(ANN)["fernleaf-signup"]!;
  assert.deepEqual([record.signedUpAt, record.welcome?.[0]?.code, record.welcome?.[0]?.used], [SIGNED_UP, "FERN15", true]);
  for (const file of [ledgerFile(profileDir(), false), welcomeFile(profileDir())]) {
    const saved = readFileSync(file, "utf8");
    assert.ok(saved.startsWith("enc:"), "sealed");
    for (const word of ["FERN15", "first order", ANN]) assert.ok(!saved.includes(word), word);
  }
  // The setting holds no address, and nothing of an email.
  const setting = vault.decrypt(readFileSync(welcomeFile(profileDir())));
  for (const word of [ANN, "FERN15", "fernleaf.example", "Welcome"]) assert.ok(!setting.includes(word), word);
});

test("an uploaded backup holds no offer, even sealed and even where it is handed one; the move file the user carries does", async () => {
  annsMail();
  await welcome.set(true);
  await checked();
  const saved = savedLedger(profileDir(), false)! as unknown as Record<string, unknown>;
  assert.ok(JSON.stringify(saved).includes("FERN15"), "the computer's own ledger has them");
  const cheap = { N: 2 ** 15, r: 8, p: 1 };
  // What the sync is given to back up, and, were it handed the ledger whole, what is sealed: opened with the user's own key.
  const synced = syncedProfiles().find((p) => p.localId === ann)!;
  const key = await newBackupKey("violet tractor seldom harbor", cheap);
  const whole = { profiles: [{ id: "aaaaaaaaaaaa", name: "Ann", profile: null, ledger: saved }], conflicts: [], savedAt: SIGNED_UP, appVersion: "1.5.0", by: "Ann's MacBook" };
  const opened = openBackup(sealBackup(whole, key), key);
  for (const held of [synced.ledger, opened]) {
    const text = JSON.stringify(held);
    for (const word of ["FERN15", "first order", "first purchase", "15%", "$10", "2027-01-14", '"welcome"']) assert.ok(!text.includes(word), `${word}: ${text}`);
  }
  // The rest of each record is there as it was.
  const records = Object.values((opened.profiles[0]!.ledger as { profiles: Record<string, Record<string, SiteRecord>> }).profiles)[0]!;
  assert.deepEqual(records["fernleaf-signup"], made(new Date(at(0, 0.1)).toISOString(), { signedUpAt: SIGNED_UP }));
  const move = { exportedAt: SIGNED_UP, appVersion: "1.5.0", profiles: [{ name: "Ann", profile: null, ledger: saved }] };
  const moved = await sealMoveFile(move, "violet tractor seldom harbor", cheap);
  for (const word of ["FERN15", "Fernleaf", "first order"]) assert.ok(!moved.toString("latin1").includes(word), word);
  assert.deepEqual(await openMoveFile(moved, "violet tractor seldom harbor"), move);
});

test("a profile a restore or an import replaced has its stores' emails read again, so its offers come back", async () => {
  annsMail();
  await welcome.set(true);
  await checked();
  // Its ledger is the backup's now, which holds no offers.
  const before = ledger.records(ANN);
  importProfiles([], [{ id: ann, content: { name: "Ann", profile: null, ledger: syncedProfiles().find((p) => p.localId === ann)!.ledger } }], []);
  await saveProfile(details("Ann", ANN));
  readWelcomeAgain(profileDir(), vault);
  assert.deepEqual((await welcome.view()).offers, []);
  await welcome.check(false);
  const view = await checked();
  assert.equal(view.on, true);
  assert.deepEqual(ledger.records(ANN), before);
});

// Nothing leaves the computer

test("nothing of an email, no offer and no count is ever sent to OneProfile's server, told to the phone, or logged", async () => {
  annsMail();
  const real = new Map<string, number>();
  const answer = globalThis.fetch;
  globalThis.fetch = (async (...args: Parameters<typeof fetch>) => {
    const host = new URL(String(args[0] instanceof Request ? args[0].url : args[0])).host;
    real.set(host, (real.get(host) ?? 0) + 1);
    return answer(...args);
  }) as typeof fetch;
  await welcome.set(true);
  const { offers } = await checked();
  assert.equal(offers.length, 2);
  await welcome.setMark("fernleaf-signup", offers[0]!.id, { used: true });
  await welcome.setMark("birch-signup", offers[1]!.id, { hidden: true });
  // The whole of it, from turning it on to marking an offer, asks Google alone.
  assert.deepEqual([...real.keys()].sort(), ["gmail.googleapis.com", "oauth2.googleapis.com"]);
  // A problem report carries the logs: nothing was printed, as a check that fails prints only why.
  assert.deepEqual(printed, []);
  globalThis.fetch = (async (...args: Parameters<typeof fetch>) => (String(args[0]).includes("gmail.googleapis.com") ? new Response("{}", { status: 500 }) : answer(...args))) as typeof fetch;
  ledger.record(ANN, "birch-signup", made(new Date(clock).toISOString(), { signedUpAt: new Date(clock).toISOString() }));
  clock += 60_000;
  await welcome.check(true);
  assert.match((await checked()).last?.note ?? "", /Gmail answered 500/);
  globalThis.fetch = answer;

  const words = ["FERN15", "first order", "first purchase", "15%", "$10", "2027-01-14", "January 14", "discount", "welcome", "Welcome to", "signedUpAt", "offers", ANN];
  const logs = scrub(printed.join("\n"), { secrets: [], home: "" });
  for (const word of words.filter((w) => w !== "offers" && w !== "welcome")) assert.ok(!logs.includes(word), `${word} logged: ${logs}`);
  assert.doesNotMatch(logs, /\b\d+ (welcome )?offers?\b/);

  // The site's outcome, and the worst a later change could do: the whole record handed over with it.
  const record = ledger.records(ANN)["fernleaf-signup"]!;
  assert.ok(record.welcome?.length);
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
  google.uninstall();
  try {
    const api = new ApiClient({ baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, token: async () => "token", retryDelayMs: 1 });
    const outcomes = new SiteOutcomeService(api, { signedIn: () => true, allowed: () => true, app: { version: "1.5.0", platform: "darwin" }, context: () => ({ secrets: [], home: "" }), batchMs: 60_000 });
    const outcome = outcomeOf({ state: "done", reason: record.reason })!;
    outcomes.add("fernleaf-signup", null, false, outcome);
    outcomes.add("fernleaf-signup", null, false, { ...record, ...outcome } as Outcome);
    await outcomes.flush();
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  assert.equal(seen.length, 1);
  for (const word of words) assert.ok(!seen[0]!.includes(word), `${word} sent: ${seen[0]}`);

  // The phone is told the account was made, as before.
  const told = resultsOf({ "fernleaf-signup": record }, [{ id: "fernleaf-signup", name: "Fernleaf", kind: "signup" }]);
  assert.deepEqual(told, [{ site: "Fernleaf", kind: "signup", at: record.at, outcome: "Account created", tone: "good" }]);
});

// How offers are merged, marked and listed

const offer = (id: string, over: Partial<WelcomeOffer> = {}): WelcomeOffer => ({ id, store: "Fernleaf", discount: "15% off your first order", said: "15% off your first order.", at: "2026-12-30T10:00:00.000Z", ...over });

test("a later email's reminder fills in what the first didn't state, and another code is another offer", () => {
  const first = offer("a");
  const reminder = offer("b", { code: "FERN15", ends: "2027-01-14", endsSaid: "Ends 1/14/2027.", at: "2027-01-02T10:00:00.000Z" });
  assert.deepEqual(mergeWelcome([first], [reminder]), [{ ...first, code: "FERN15", ends: "2027-01-14", endsSaid: "Ends 1/14/2027." }]);
  assert.equal(mergeWelcome([reminder], [offer("c", { code: "OTHER15" })])?.length, 2);
  assert.deepEqual(mergeWelcome([first], [first]), [first]);
  assert.equal(mergeWelcome(undefined, []), undefined);
});

test("an offer marked used or hidden stays so as a reminder of it comes, and a mark is taken back", () => {
  const used = markWelcome([offer("a", { code: "A1B2" })], "a", { used: true })!;
  assert.equal(used[0]!.used, true);
  assert.deepEqual(mergeWelcome(used, [offer("b", { code: "A1B2", at: "2027-01-02T10:00:00.000Z" })]), used);
  assert.deepEqual(markWelcome(used, "a", { used: false }), [offer("a", { code: "A1B2" })]);
  assert.deepEqual(markWelcome(used, "other", { hidden: true }), used);
});

test("the list has the soonest to end first, and folds away those used, ended and hidden", () => {
  const now = new Date(2027, 0, 14, 18);
  const offers = [offer("none", { at: "2026-12-29T10:00:00.000Z" }), offer("late", { ends: "2027-02-01" }), offer("newer"), offer("today", { ends: "2027-01-14" })];
  assert.deepEqual([...offers].sort(byEnd).map((o) => o.id), ["today", "late", "newer", "none"]);
  assert.deepEqual(offers.map((o) => welcomeGroup(o, now)), ["open", "open", "open", "open"]);
  assert.equal(welcomeGroup(offer("past", { ends: "2027-01-13" }), now), "ended");
  assert.equal(welcomeGroup(offer("past", { ends: "2027-01-13", used: true }), now), "used");
  assert.equal(welcomeGroup(offer("past", { used: true, hidden: true }), now), "hidden");
});
