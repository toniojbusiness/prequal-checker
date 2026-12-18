// The account's plan in the app: this computer's machine key, which the backend tells one
// computer's trial from another's by, and what the Account card says of the plan's state.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { machineIdOf, machineKeyOf, machineKeyReader, type MachineIdSources } from "../src/main/api/machineKey";
import { atProfileLimit, claimRefusal, countdown, coversNote, intervalSwitch, lastDay, peopleIn, PLAN_PRICES, planStatus, profileLimitNote, profileLimitOf, profilesCount, replaceQuestion, RUN_EXPLAINED, runsSoFar, saveRefusal, termLines, TRIAL_SIGNUPS, trialLeft, YEARLY_SAVING } from "../src/shared/plan";
import { TELEGRAM_HANDLE, TELEGRAM_URL } from "../src/shared/contact";
import type { PlanView, SwitchQuoteView } from "../src/shared/types";

const MAC_ID = "564D8B3C-1A2B-4C3D-9E8F-0123456789AB";

/** Machine ids read from what each OS answers, as the tests say it does. */
function sources(answers: { run?: (file: string, args: string[]) => string; read?: Record<string, string> }): MachineIdSources & { ran: string[][] } {
  const ran: string[][] = [];
  return {
    ran,
    run: async (file, args) => {
      ran.push([file, ...args]);
      if (!answers.run) throw new Error("no such command");
      return answers.run(file, args);
    },
    read: async (file) => {
      const text = answers.read?.[file];
      if (text === undefined) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      return text;
    },
  };
}

test("a machine key is an HMAC of the machine id: 43 characters, the same for the same id however it is written, and nothing like it", () => {
  const key = machineKeyOf(MAC_ID);
  assert.match(key, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(machineKeyOf(` ${MAC_ID.toLowerCase()}\n`), key);
  assert.notEqual(machineKeyOf("564d8b3c-1a2b-4c3d-9e8f-0123456789ac"), key);
  for (const part of MAC_ID.toLowerCase().split("-")) assert.ok(!key.toLowerCase().includes(part));
});

test("on a Mac the machine id is IOPlatformUUID, from ioreg", async () => {
  const mac = sources({ run: () => `+-o J316sAP  <class IOPlatformExpertDevice>\n    {\n      "IOPlatformSerialNumber" = "C02XXXXX"\n      "IOPlatformUUID" = "${MAC_ID}"\n    }\n` });
  assert.equal(await machineIdOf("darwin", mac), MAC_ID.toLowerCase());
  assert.deepEqual(mac.ran, [["/usr/sbin/ioreg", "-rd1", "-c", "IOPlatformExpertDevice"]]);
});

test("on Windows it is the registry's MachineGuid, from the 64-bit view", async () => {
  const pc = sources({ run: () => "\r\nHKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Cryptography\r\n    MachineGuid    REG_SZ    3f1e2d4c-5b6a-4789-8a0b-1c2d3e4f5a6b\r\n\r\n" });
  assert.equal(await machineIdOf("win32", pc), "3f1e2d4c-5b6a-4789-8a0b-1c2d3e4f5a6b");
  assert.match(pc.ran[0]?.[0] ?? "", /System32\\reg\.exe$/);
  assert.deepEqual(pc.ran[0]?.slice(1), ["query", "HKLM\\SOFTWARE\\Microsoft\\Cryptography", "/v", "MachineGuid", "/reg:64"]);
});

test("on Linux it is /etc/machine-id, or D-Bus's", async () => {
  assert.equal(await machineIdOf("linux", sources({ read: { "/etc/machine-id": "0123456789abcdef0123456789abcdef\n" } })), "0123456789abcdef0123456789abcdef");
  assert.equal(await machineIdOf("linux", sources({ read: { "/var/lib/dbus/machine-id": "fedcba9876543210fedcba9876543210" } })), "fedcba9876543210fedcba9876543210");
});

test("a machine id that can't be read, or isn't one, is none", async () => {
  assert.equal(await machineIdOf("darwin", sources({})), null);
  assert.equal(await machineIdOf("darwin", sources({ run: () => '"IOPlatformUUID" = ""' })), null);
  assert.equal(await machineIdOf("darwin", sources({ run: () => '"IOPlatformUUID" = "not-a-uuid"' })), null);
  assert.equal(await machineIdOf("win32", sources({ run: () => "ERROR: The system was unable to find the specified registry key or value." })), null);
  assert.equal(await machineIdOf("linux", sources({ read: { "/etc/machine-id": "uninitialized\n" } })), null);
  assert.equal(await machineIdOf("freebsd", sources({})), null);
});

test("the machine key is read once a process, and again after a read that found none", async () => {
  let reads = 0;
  const key = machineKeyReader(async () => (reads++ ? MAC_ID : null));
  assert.equal(await key(), null);
  assert.equal(await key(), machineKeyOf(MAC_ID));
  assert.equal(await key(), machineKeyOf(MAC_ID));
  assert.equal(reads, 2);
  const failing = machineKeyReader(async () => Promise.reject(new Error("ioreg: not found")));
  assert.equal(await failing(), null);
});

const NOW = Date.parse("2026-10-14T12:00:00Z");
const plan = (view: Partial<PlanView>): PlanView => ({ state: "TRIAL", plan: "pro", maxProfiles: null, usage: null, role: null, testerEndsAt: null, businessPriceCents: null, businessEndsAt: null, allowed: true, reason: "trial", trialSignupsLeft: 27, trialSignups: 30, periodEnd: null, cancelAtPeriodEnd: false, graceEndsAt: null, followedBy: null, interval: null, ...view });
const status = (view: Partial<PlanView>, now = NOW) => planStatus(plan(view), now, { locale: "en-US", timeZone: "UTC" });

const SUBSCRIBE = [
  { kind: "subscribe", label: "OneProfile Run · $50 per profile per run, charged when the run starts", plan: "run", detail: "$50 per profile per run, charged when the run starts, on the card you save, for 1 computer and any number of profiles" },
  { kind: "subscribe", label: "OneProfile Pro yearly · $699/yr · save 70%, 2 computers · unlimited profiles", plan: "pro", interval: "year", detail: "$699 a year, 70% less than monthly, for 2 computers and any number of profiles" },
  { kind: "subscribe", label: "OneProfile Pro · $199/mo · 2 computers · unlimited profiles", plan: "pro", detail: "$199 a month for 2 computers and any number of profiles" },
];

test("a trial says its sign-ups left, never a countdown, what it covers, and offers either plan at its price, with what a run is", () => {
  const trial = status({});
  assert.equal(trial?.kind, "trial");
  assert.equal(trial?.tone, "info");
  assert.equal(trial?.title, "Free trial: 27 of 30 sign-ups left");
  assert.equal(trial?.text, "Sign-ups and simple sign-ups, for any number of profiles. Prequalifications, hard pull applications and quotes need a plan: subscribe any time.");
  assert.equal(trial?.until, null);
  assert.deepEqual(trial?.actions, SUBSCRIBE);
  assert.equal(trial?.note, RUN_EXPLAINED);
  assert.equal(RUN_EXPLAINED, "One run is one YOLO pass over all sections for one profile, or one site run alone. Running its sites again within 24 hours is included.");
  assert.equal(trial?.line, false);
  // Its last few in the warning colour; none left, its last sign-ups finishing.
  assert.deepEqual([status({ trialSignupsLeft: 3 })?.tone, status({ trialSignupsLeft: 4 })?.tone], ["warn", "info"]);
  const none = status({ trialSignupsLeft: 0 });
  assert.deepEqual([none?.title, none?.text, none?.actions], ["Free trial: 0 of 30 sign-ups left", "Its last sign-ups are finishing. Choose a plan to keep using OneProfile.", SUBSCRIBE]);
  assert.equal(status({ trialSignupsLeft: null, trialSignups: null })?.title, "Free trial: 30 of 30 sign-ups left", "counts not given: the terms' 30");
  assert.equal(trialLeft(1, 1), "Free trial: 1 of 1 sign-up left");
});

test("profiles wait at a tester's 2 people alone, the note saying so: Pro, Run, Business, the trial and the owner's never", () => {
  const tester = profileLimitOf(plan({ state: "TESTER", role: "tester", reason: "tester", maxProfiles: 2 }));
  assert.deepEqual(tester, { max: 2, tester: true, used: null });
  assert.equal(atProfileLimit(tester, 1), false, "below it");
  assert.equal(atProfileLimit(tester, 2), true, "at it");
  assert.equal(atProfileLimit(tester, 3), true, "past it, as one made before");
  assert.equal(profileLimitNote(tester), "Your tester access covers 2 people, and both are in use.");
  const trial = profileLimitOf(plan({}));
  const pro = profileLimitOf(plan({ state: "ACTIVE", plan: "pro", reason: "subscription_active", maxProfiles: null }));
  const run = profileLimitOf(plan({ state: "ACTIVE", plan: "run", reason: "subscription_active", maxProfiles: null }));
  const business = profileLimitOf(plan({ state: "ACTIVE", plan: "business", reason: "subscription_active", maxProfiles: null }));
  const owner = profileLimitOf(plan({ state: "OWNER", plan: null, role: "owner", reason: "owner", maxProfiles: null }));
  for (const limit of [trial, pro, run, business, owner]) assert.deepEqual([limit, atProfileLimit(limit, 500)], [{ max: null, tester: false, used: null }, false], "no limit");
  // A limit an override set, on a plan: said as the plan's.
  assert.equal(profileLimitNote({ max: 1, tester: false }), "Your plan covers 1 person, and it is in use.");
});

test("the account's people are the backend's count, or this computer's saved profiles where more; the card counts them against a limit, and says one reached", () => {
  // The owner's 3 for a tester, 2 people claimed on every computer of the account.
  const tester = profileLimitOf(plan({ state: "TESTER", role: "tester", reason: "tester", maxProfiles: 3, profilesUsed: 2 }));
  assert.deepEqual(tester, { max: 3, tester: true, used: 2 });
  assert.deepEqual([peopleIn(tester, 1), peopleIn(tester, 3), peopleIn({ ...tester, used: null }, 1)], [2, 3, 1], "another computer's people count; offline saves too");
  assert.deepEqual([atProfileLimit(tester, 1), atProfileLimit({ ...tester, used: 3 }, 1), atProfileLimit(tester, 3)], [false, true, true]);
  assert.deepEqual([profilesCount(tester, 1), profilesCount({ ...tester, used: 3 }, 2), profilesCount({ max: null, tester: false, used: 7 }, 2)], ["Profiles: 2 of 3", "Profiles: 3 of 3", null]);
  assert.equal(profileLimitNote({ ...tester, used: 3 }), "Your tester access covers 3 people, and all 3 are in use.");
  assert.equal(profileLimitNote({ max: 5, tester: false }), "Your plan covers 5 people, and all 5 are in use.", "an owner's limit on a customer's plan");
  assert.equal(profileLimitNote({ max: 3, tester: true, used: 4 }), "Your tester access covers 3 people, and 4 are in use.", "a limit lowered below its people");
  assert.equal(coversNote(tester), "Your tester access covers 3 people.");
  // A save of another person refused at the limit: nothing saved, and how to save.
  assert.equal(saveRefusal({ max: 3, tester: true }), "These details are a different person, and your tester access covers 3 people, all in use. They weren't saved: change the name, date of birth or SSN back.");
  assert.equal(saveRefusal({ max: 2, tester: false }), "These details are a different person, and your plan covers 2 people, both in use. They weren't saved: change the name, date of birth or SSN back.");
  assert.equal(saveRefusal({ max: 1, tester: true }), "These details are a different person, and your tester access covers 1 person, already in use. They weren't saved: change the name, date of birth or SSN back.");
});

test("the countdown: days and hours, hours and minutes, minutes and seconds, then ending", () => {
  assert.equal(countdown(NOW + 2 * 86_400_000 + 5 * 3_600_000, NOW), "2 days 5 h left");
  assert.equal(countdown(NOW + 86_400_000, NOW), "1 day left");
  assert.equal(countdown(NOW + 86_399_000, NOW), "23 h 59 min left");
  assert.equal(countdown(NOW + 3_600_000, NOW), "1 h 0 min left");
  assert.equal(countdown(NOW + 3_599_000, NOW), "59 min 59 s left");
  assert.equal(countdown(NOW + 65_000, NOW), "1 min 05 s left");
  assert.equal(countdown(NOW + 400, NOW), "1 s left");
  assert.equal(countdown(NOW, NOW), "Ending now");
  assert.equal(countdown(NOW - 5000, NOW), "Ending now");
});

test("a discounted renewal says what will happen: free or what's off until when, and the next charge; none left, or cancelled, as before", () => {
  const pro = { state: "ACTIVE", plan: "pro", reason: "subscription_active", periodEnd: "2026-11-17T08:00:00Z", interval: "month" } as const;
  const text = (view: Partial<PlanView>) => status({ ...pro, ...view })?.text;
  // The captain's customer: a free year.
  const freeYear = { percentOff: 100, amountOffCents: null, until: "2027-11-17T08:00:00Z" };
  assert.equal(text({ discount: freeYear, nextChargeCents: 0 }), "free until Nov 17, 2027 · next charge $0 on Nov 17");
  assert.equal(`${status({ ...pro, discount: freeYear, nextChargeCents: 0 })?.title} · ${text({ discount: freeYear, nextChargeCents: 0 })}`, "Pro plan · free until Nov 17, 2027 · next charge $0 on Nov 17", "the line beside Manage");
  assert.equal(text({ discount: { percentOff: 20, amountOffCents: null, until: "2027-01-17T08:00:00Z" }, nextChargeCents: 15920 }), "20% off until Jan 17, 2027 · next charge $159.20 on Nov 17");
  assert.equal(text({ discount: { percentOff: 20, amountOffCents: null, until: "2026-12-17T08:00:00Z" }, nextChargeCents: 15920 }), "20% off until Dec 17 · next charge $159.20 on Nov 17", "this year's end, without its year");
  assert.equal(text({ discount: { percentOff: null, amountOffCents: 5000, until: null }, nextChargeCents: 14900 }), "$50 off · next charge $149 on Nov 17", "for good: no end");
  assert.equal(text({ discount: { percentOff: 100, amountOffCents: null, until: null }, nextChargeCents: 0 }), "free · next charge $0 on Nov 17");
  assert.equal(text({ discount: { percentOff: 20, amountOffCents: null, until: null }, nextChargeCents: null }), "20% off · renews Nov 17", "Stripe's charge not read: the renewal alone");
  // None left: the next renewal is charged in full already, or the subscription ends.
  assert.equal(text({ discount: { percentOff: 100, amountOffCents: null, until: "2026-11-17T08:00:00Z" }, nextChargeCents: 0 }), "renews Nov 17");
  assert.equal(text({ discount: freeYear, nextChargeCents: 0, cancelAtPeriodEnd: true }), "ends Nov 17");
  assert.equal(text({ discount: null, nextChargeCents: null }), "renews Nov 17");
  // Yearly: its title says so, the renewal a year ahead with its year.
  const yearly = status({ ...pro, interval: "year", periodEnd: "2027-10-14T12:00:00Z", discount: { percentOff: 20, amountOffCents: null, until: "2028-10-14T12:00:00Z" }, nextChargeCents: 55920 });
  assert.equal(`${yearly?.title} · ${yearly?.text}`, "Pro yearly · 20% off until Oct 14, 2028 · next charge $559.20 on Oct 14, 2027");
});

test("a switch quoted with a discount on the subscription says so: the period free, and the credit left", () => {
  // Dev's preview: a free year put on a monthly Pro paid for, then the switch to yearly asked.
  const yearly = intervalSwitch("year", { interval: "year", priceCents: 0, unusedCents: 19895, dueCents: 0, creditCents: 19895, renewsAt: "2027-10-21T23:04:21Z", at: "2026-10-21T23:20:00Z" }, () => "Oct 21, 2027");
  assert.deepEqual([yearly.label, yearly.detail], [
    "Switch to yearly · nothing to pay today",
    "Pro yearly from today, instead of $199 a month: the year free with your discount, less $198.95 for the unused part of this month, so nothing is charged now, and the $198.95 left is credit that pays your next charges (it isn't paid back as money). Your year starts today and renews Oct 21, 2027.",
  ]);
  // 20% off the year: still less than the month's unused part? Then credit is left too.
  assert.match(intervalSwitch("year", { interval: "year", priceCents: 55920, unusedCents: 19000, dueCents: 36920, creditCents: 0, renewsAt: "2027-10-21T23:04:21Z", at: "2026-10-21T23:20:00Z" }).detail ?? "", /: \$559\.20 for the year, less \$190\.00 for the unused part of this month, so \$369\.20 is charged now\. Your year/);
  const monthly = intervalSwitch("month", { interval: "month", priceCents: 0, unusedCents: 60000, dueCents: 0, creditCents: 60000, renewsAt: "2026-11-21T23:04:21Z", at: "2026-10-21T23:20:00Z" });
  assert.match(monthly.detail ?? "", /the unused part of your year, \$600\.00, becomes credit that pays the months after, this month free with your discount, so nothing is charged now/);
});

test("a paid plan is a line: Pro's renewal, a switch to Run, Pro the other way (monthly or yearly), and Manage (Stripe's billing page)", () => {
  assert.deepEqual(status({ state: "ACTIVE", plan: "pro", reason: "subscription_active", periodEnd: "2026-11-13T00:00:00Z" }), {
    kind: "active",
    tone: "ok",
    pill: "Signed in",
    title: "Pro plan",
    text: "renews Nov 13",
    until: null,
    actions: [
      { kind: "switch", label: "Switch to Run", plan: "run", detail: "$50 per profile per run, charged when the run starts, for 1 computer and any number of profiles, from the end of the Pro month you paid for" },
      { kind: "switch", label: "Switch to yearly", plan: "pro", interval: "year", detail: "$699 a year instead of $199 a month, 70% less: charged now, less the unused part of this month" },
      { kind: "manage", label: "Manage" },
    ],
    line: true,
    note: null,
  });
  assert.equal(status({ state: "ACTIVE", reason: "subscription_active" })?.text, "active");
  assert.equal(status({ state: "ACTIVE", plan: "pro", reason: "subscription_active", periodEnd: "2026-11-13T00:00:00Z", interval: "month" })?.text, "renews Nov 13", "monthly said as before");
  // Yearly: said so, its renewal a year ahead with its year, and the switch back to monthly.
  const yearly = status({ state: "ACTIVE", plan: "pro", reason: "subscription_active", periodEnd: "2027-10-14T12:00:00Z", interval: "year" });
  assert.deepEqual([yearly?.title, yearly?.text, yearly?.line], ["Pro yearly", "renews Oct 14, 2027", true]);
  assert.deepEqual(yearly?.actions, [
    { kind: "switch", label: "Switch to Run", plan: "run", detail: "$50 per profile per run, charged when the run starts, for 1 computer and any number of profiles, from the end of the Pro year you paid for" },
    { kind: "switch", label: "Switch to monthly", plan: "pro", interval: "month", detail: "$199 a month instead of $699 a year: the unused part of your year is credited to your monthly charges" },
    { kind: "manage", label: "Manage" },
  ]);
  assert.equal(status({ state: "ACTIVE", plan: "pro", reason: "subscription_active", periodEnd: "2027-10-14T12:00:00Z", interval: "year", cancelAtPeriodEnd: true })?.text, "ends Oct 14, 2027");
  assert.equal(YEARLY_SAVING, "70%", "$699 against 12 × $199 ($2,388)");
});

test("Pro's Switch to the other interval says what it comes to now, where the backend quoted it: what is paid today, and the move at once, from today", () => {
  const quoted = (quote: SwitchQuoteView, view: Partial<PlanView>) => planStatus(plan({ state: "ACTIVE", plan: "pro", reason: "subscription_active", ...view }), NOW, { locale: "en-US", timeZone: "UTC" }, quote)?.actions.find((action) => action.plan === "pro");
  // Monthly, 10 days in (dev's preview): the year less the month's unused part, paid today, the year from today.
  const toYearly: SwitchQuoteView = { interval: "year", priceCents: 69900, unusedCents: 13481, dueCents: 56419, creditCents: 0, renewsAt: "2027-10-14T12:00:00Z", at: "2026-10-14T12:00:00Z" };
  assert.deepEqual(quoted(toYearly, { interval: "month", periodEnd: "2026-11-04T12:00:00Z" }), {
    kind: "switch",
    label: "Switch to yearly · pay $564.19 today",
    plan: "pro",
    interval: "year",
    detail: "Pro yearly from today, instead of $199 a month: $699.00 for the year, less $134.81 for the unused part of this month, so $564.19 is charged now. Your year starts today and renews Oct 14, 2027.",
  });
  // Yearly, 30 days in: the year's unused part pays the first month, and the rest is credit.
  const toMonthly: SwitchQuoteView = { interval: "month", priceCents: 19900, unusedCents: 64155, dueCents: 0, creditCents: 44255, renewsAt: "2026-11-14T12:00:00Z", at: "2026-10-14T12:00:00Z" };
  assert.deepEqual(quoted(toMonthly, { interval: "year", periodEnd: "2027-09-14T12:00:00Z" }), {
    kind: "switch",
    label: "Switch to monthly · $641.55 credit",
    plan: "pro",
    interval: "month",
    detail: "Pro monthly from today, instead of $699 a year: the unused part of your year, $641.55, becomes credit that pays this month's $199.00, and the $442.55 left pays the months after, so nothing is charged now. The credit isn't paid back as money. Your first month renews Nov 14.",
  });
  // Late in the year: the unused part pays part of the first month, the rest charged now.
  const late = intervalSwitch("month", { ...toMonthly, unusedCents: 5000, dueCents: 14900, creditCents: 0 });
  assert.deepEqual([late.label, late.detail], ["Switch to monthly · pay $149.00 today", "Pro monthly from today, instead of $699 a year: the unused part of your year, $50.00, becomes credit that pays $50.00 of this month's $199.00, so $149.00 is charged now. The credit isn't paid back as money."]);
  // A referral's credit on the account pays part of the yearly charge, or all of it.
  const withCredit = intervalSwitch("year", { ...toYearly, dueCents: 51419 });
  assert.match(withCredit.detail ?? "", /less \$134\.81 for the unused part of this month and \$50\.00 of your account's credit, so \$514\.19 is charged now/);
  assert.equal(intervalSwitch("year", { ...toYearly, dueCents: 0 }).label, "Switch to yearly · nothing to pay today");
  // No quote, one for the other way (a plan just moved), or a subscription ending: the switch as before.
  for (const [quote, view] of [[null, { interval: "month" }], [toMonthly, { interval: "month" }], [toYearly, { interval: "year" }]] as const) {
    assert.deepEqual(quoted(quote as SwitchQuoteView, view), view.interval === "month" ? { kind: "switch", label: "Switch to yearly", plan: "pro", interval: "year", detail: "$699 a year instead of $199 a month, 70% less: charged now, less the unused part of this month" } : { kind: "switch", label: "Switch to monthly", plan: "pro", interval: "month", detail: "$199 a month instead of $699 a year: the unused part of your year is credited to your monthly charges" });
  }
  assert.equal(quoted(toYearly, { interval: "month", cancelAtPeriodEnd: true })?.label, "Switch to yearly", "ending: no amount, as the portal renews it first");
});

test("a plan button's terms break after a comma, never mid-phrase: Run's and Pro yearly's in two lines, Pro's in one", () => {
  assert.deepEqual(termLines("$50 per profile per run, charged when the run starts"), ["$50 per profile per run,", "charged when the run starts"]);
  assert.deepEqual(termLines("$199/mo · 2 computers · unlimited profiles"), ["$199/mo · 2 computers · unlimited profiles"]);
  assert.deepEqual(termLines("$699/yr · save 70%, 2 computers · unlimited profiles"), ["$699/yr · save 70%,", "2 computers · unlimited profiles"], "Pro yearly's in two");
});

test("a Run plan's line: what a run costs, its runs this month and what they were charged, and a switch to Pro", () => {
  const run = status({ state: "ACTIVE", plan: "run", reason: "subscription_active", usage: { runs: 2, centsPerRun: 5000 } });
  assert.deepEqual([run?.title, run?.text, run?.note, run?.line], ["Run plan", "$50 a run", "2 runs this month · $100 charged", true]);
  assert.deepEqual(run?.actions, [
    { kind: "switch", label: "Switch to Pro", plan: "pro", detail: "$199 a month for 2 computers and any number of profiles" },
    { kind: "switch", label: "Switch to Pro yearly", plan: "pro", interval: "year", detail: "$699 a year, 70% less than monthly, for 2 computers and any number of profiles" },
    { kind: "manage", label: "Manage" },
  ]);
  assert.deepEqual([runsSoFar({ runs: 1, centsPerRun: 5000 }), runsSoFar({ runs: 0, centsPerRun: 5000 }), runsSoFar({ runs: 25, centsPerRun: 5000 }), runsSoFar({ runs: 2, centsPerRun: 1995 }), runsSoFar(null)], ["1 run this month · $50 charged", "No runs yet this month", "25 runs this month · $1,250 charged", "2 runs this month · $39.90 charged", null]);
  assert.equal(status({ state: "ACTIVE", plan: "run", reason: "subscription_active" })?.note, null, "nothing said where the backend doesn't");
});

test("Pro switching to Run: a line saying Run follows the Pro month paid for, and on what terms, with Manage (where Pro can be kept)", () => {
  const switching = status({ state: "CANCELLED", plan: "pro", reason: "cancelled_until_period_end", periodEnd: "2026-11-13T00:00:00Z", cancelAtPeriodEnd: true, followedBy: "run" });
  assert.deepEqual(switching, {
    kind: "switching",
    tone: "ok",
    pill: "Signed in",
    title: "Pro plan",
    text: "Run from Nov 13",
    until: null,
    actions: [{ kind: "manage", label: "Manage" }],
    line: true,
    note: "Pro stays on until Nov 13, then OneProfile Run: $50 per profile per run, charged when the run starts.",
  });
});

test("a payment that failed: its grace counted down with Fix payment, then paused", () => {
  const due = status({ state: "PAST_DUE", reason: "past_due_grace", graceEndsAt: "2026-10-16T18:30:00Z" });
  assert.equal(due?.kind, "past-due");
  assert.equal(due?.tone, "warn");
  assert.equal(due?.pill, "Payment issue");
  assert.equal(due?.title, "Payment didn't go through");
  assert.equal(due?.text, "We couldn't take this month's payment for Pro. OneProfile keeps working until Oct 16 at 6:30 PM while you update your payment method.");
  assert.equal(due?.until, Date.parse("2026-10-16T18:30:00Z"));
  assert.deepEqual(due?.actions, [{ kind: "fix-payment", label: "Fix payment" }]);
  const paused = status({ state: "PAST_DUE", allowed: false, reason: "payment_past_due" });
  assert.equal(paused?.kind, "paused");
  assert.equal(paused?.tone, "danger");
  assert.equal(paused?.title, "Pro is paused");
  assert.match(paused?.text ?? "", /more than 3 days late/);
  assert.deepEqual(paused?.actions, [{ kind: "fix-payment", label: "Fix payment" }]);
  assert.match(status({ state: "PAST_DUE", reason: "past_due_grace", graceEndsAt: "2026-10-16T18:30:00Z", interval: "year" })?.text ?? "", /^We couldn't take this year's payment for Pro\./, "a yearly renewal's");
});

test("cancelled: on until its period's end, with Resubscribe; then ended, with either plan", () => {
  const cancelled = status({ state: "CANCELLED", plan: "pro", reason: "cancelled_until_period_end", periodEnd: "2026-11-13T00:00:00Z", cancelAtPeriodEnd: true });
  assert.equal(cancelled?.kind, "cancelled");
  assert.equal(cancelled?.text, "Pro stays on until Nov 13, and you won't be charged again. Resubscribe to keep it after that.");
  assert.deepEqual(cancelled?.actions, [{ kind: "resubscribe", label: "Resubscribe" }]);
  assert.equal(status({ state: "CANCELLED", plan: "pro", reason: "cancelled_until_period_end", periodEnd: null, cancelAtPeriodEnd: true, interval: "year" })?.text, "Pro stays on until the end of the year you paid for, and you won't be charged again. Resubscribe to keep it after that.");
  const ended = status({ state: "EXPIRED", allowed: false, reason: "subscription_ended", periodEnd: "2026-10-01T00:00:00Z" });
  assert.equal(ended?.kind, "subscription-ended");
  assert.equal(ended?.title, "Your subscription has ended");
  assert.match(ended?.text ?? "", /^Pro ended on Oct 1\. Subscribe again/);
  assert.deepEqual(ended?.actions, SUBSCRIBE);
});

test("expired: each way of having no plan says why, and offers either plan at its price", () => {
  const ended = status({ state: "EXPIRED", allowed: false, reason: "trial_ended", trialSignupsLeft: 0 });
  assert.equal(ended?.title, "Your free trial is over");
  assert.equal(ended?.text, "You've used its 30 sign-ups. Choose a plan to keep using OneProfile.");
  assert.equal(ended?.pill, "Expired");
  assert.deepEqual(ended?.actions, SUBSCRIBE);
  assert.equal(status({ state: "EXPIRED", plan: null, allowed: false, reason: "trial_used_on_this_computer" })?.title, "No free trial on this computer");
  assert.equal(status({ state: "EXPIRED", plan: null, allowed: false, reason: "computer_unidentified" })?.title, "Your free trial couldn't start");
  assert.equal(status({ state: "EXPIRED", plan: null, allowed: false, reason: "no_trial_or_subscription" })?.title, "No plan yet");
  assert.equal(status({ state: "EXPIRED", plan: null, allowed: false, reason: "a_new_reason" })?.title, "No plan yet", "a reason the app doesn't know: the state alone");
});

test("turned off: what it means and where to ask, with no button", () => {
  const off = status({ state: "DISABLED", plan: null, allowed: false, reason: "account_disabled" });
  assert.equal(off?.kind, "disabled");
  assert.equal(off?.tone, "danger");
  assert.equal(off?.text, "OneProfile can't be used with it. If you think that's a mistake, message us on Telegram: @keionlv.");
  assert.deepEqual(off?.actions, []);
});

test("nothing before the backend says, or while the terms are to be accepted", () => {
  assert.equal(status({ state: "unknown", plan: null, reason: null }), null);
  assert.equal(status({ state: "EXPIRED", plan: null, allowed: false, reason: "terms_required" }), null);
});

test("the prices and the trial's sign-ups said are the terms of service's, and the contact is theirs", () => {
  const terms = readFileSync(`${__dirname}/../legal/terms-of-service.md`, "utf8");
  assert.ok(terms.includes(`| Price | ${PLAN_PRICES.pro} a month, or ${PLAN_PRICES.proYearly} a year | ${PLAN_PRICES.run} per profile per run |`));
  assert.ok(terms.includes(`free for ${TRIAL_SIGNUPS} sign-ups`), "the trial's size");
  assert.ok(terms.includes(`Telegram: ${TELEGRAM_HANDLE} (${TELEGRAM_URL})`));
});

test("the owner's account and a running tester's are a line; a tester's ended offers Subscribe", () => {
  assert.deepEqual(status({ state: "OWNER", plan: null, role: "owner", reason: "owner", trialSignupsLeft: null, trialSignups: null }), { kind: "owner", tone: "ok", pill: "Owner", title: "Owner", text: "unrestricted, never billed", until: null, actions: [], line: true, note: null });
  const tester = status({ state: "TESTER", role: "tester", reason: "tester", testerEndsAt: "2026-12-01T00:00:00Z" });
  assert.deepEqual([tester?.kind, tester?.title, tester?.text, tester?.line, tester?.actions], ["tester", "Pro tester", "through Nov 30", true, []], "no billing button");
  assert.equal(status({ state: "TESTER", role: "tester", reason: "tester" })?.text, "no end date");
  assert.equal(status({ state: "TESTER", role: "tester", reason: "tester", testerEndsAt: "2027-01-16T00:00:00Z" })?.text, "through Jan 15, 2027");
  const ended = status({ state: "EXPIRED", plan: null, allowed: false, reason: "tester_ended" });
  assert.deepEqual([ended?.kind, ended?.tone, ended?.title, ended?.actions], ["tester-ended", "warn", "Your tester access has ended", SUBSCRIBE]);
  // The last day an end at the first moment of a day covers is the day before.
  assert.equal(lastDay("2026-12-01T00:00:00Z", NOW, { locale: "en-US", timeZone: "UTC" }), "Nov 30");
  assert.equal(lastDay("2026-12-01T05:00:00Z", NOW, { locale: "en-US", timeZone: "America/New_York" }), "Nov 30");
  assert.equal(lastDay("soon", NOW), "its end");
});

test("a profile whose person a tester's access doesn't cover: why its run didn't start, and Replace this person, which says it uses a person swap", () => {
  const refused = { profile: "Sam Jr", profileId: "jr", included: false, used: 2, max: 2, replaceable: true, swapsLeft: 2, swapsPer30Days: 2, nextSwapAt: null, tester: true };
  assert.equal(claimRefusal(refused), "Your tester access covers 2 people, and Sam Jr is a different person. To run them, use Replace this person on your Account: it uses 1 of your 2 person swaps in 30 days.");
  assert.equal(claimRefusal({ ...refused, max: 1, tester: false }), "Your plan covers 1 person, and Sam Jr is a different person. To run them, use Replace this person on your Account: it uses 1 of your 2 person swaps in 30 days.", "a limit an override set");
  assert.equal(
    claimRefusal({ ...refused, swapsLeft: 0, nextSwapAt: "2026-11-13T12:00:00Z" }, { locale: "en-US", timeZone: "UTC" }),
    "Your tester access covers 2 people, and Sam Jr is a different person. You've used your person swaps for the last 30 days: the next is free on Nov 13. Change the profile back first.",
  );
  assert.equal(claimRefusal({ ...refused, replaceable: false }), "Your tester access covers 2 people, and Sam Jr is a different person. Your other profiles here are the people it covers: remove one first.");
  assert.equal(claimRefusal({ ...refused, max: 1, replaceable: false }), "Your tester access covers 1 person, and Sam Jr is a different person. Your other profiles here are the person it covers: remove one first.");
  assert.match(replaceQuestion(refused), /^Replace a person with Sam Jr\? .* It uses 1 of your 2 person swaps in 30 days, and can't be undone\. You have 2 of 2 left\.$/);
});
