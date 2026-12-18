// What the computer and its paired phone say (src/shared/phoneProtocol.ts), and what the computer
// tells it of the app (src/main/phone/snapshot.ts): every command checked before it is acted on,
// a push subscription's shape, and the outcomes, questions, scheduled run and finished run as the
// phone shows them, with nothing of a profile's values.
import assert from "node:assert/strict";
import { test } from "node:test";
import { finishedSummary, lastEnded, lastRunOf, questionsOf, resultsOf, scheduleWhat, yoloRunning } from "../src/main/phone/snapshot";
import { commandOf, subscriptionOf } from "../src/shared/phoneProtocol";
import type { SiteRecord, YoloRun } from "../src/shared/types";

test("the phone's commands are taken only in their shape", () => {
  assert.deepEqual(commandOf({ t: "hello" }), { t: "hello" });
  assert.deepEqual(commandOf({ t: "stop", extra: 1 }), { t: "stop" });
  assert.deepEqual(commandOf({ t: "start", profileId: "p1", scope: "everything", count: 12, parallel: 3 }), { t: "start", profileId: "p1", scope: "everything", count: 12, parallel: 3 });
  assert.deepEqual(commandOf({ t: "plan", profileId: "p1", scope: "simple" }), { t: "plan", profileId: "p1", scope: "simple" });
  assert.deepEqual(commandOf({ t: "answer", prompt: "p4", code: " 48213 " }), { t: "answer", prompt: "p4", code: "48213" });
  assert.deepEqual(commandOf({ t: "answer", prompt: "p4", answers: [{ question: "Home park", answer: "Magic Mountain" }] }), { t: "answer", prompt: "p4", answers: [{ question: "Home park", answer: "Magic Mountain" }] });
  for (const bad of [
    {},
    { t: "format" },
    { t: "start", profileId: "p1", scope: "everything", count: 1.5, parallel: 1 },
    { t: "start", profileId: "p1", scope: "all", count: 1, parallel: 1 },
    { t: "start", profileId: "p1", scope: "signup", count: 1, parallel: 0 },
    { t: "plan", profileId: "x".repeat(65), scope: "signup" },
    { t: "answer", prompt: "p4", code: "<script>" },
    { t: "answer", prompt: "p4", answers: [] },
    { t: "answer", prompt: "p4", answers: [{ question: "q", answer: "" }] },
    { t: "question", site: "s", question: "q\u0000", answer: "a" },
    { t: "push", subscription: { endpoint: "http://fcm.googleapis.com/x", keys: { p256dh: "a", auth: "b" } } },
  ]) {
    assert.equal(commandOf(bad as Record<string, unknown>), null, JSON.stringify(bad));
  }
  assert.deepEqual(commandOf({ t: "push", subscription: null }), { t: "push", subscription: null });
});

test("a start of several profiles at once carries each one's part, its first's as a start of one for an older computer", () => {
  const profiles = [{ profileId: "p1", count: 12, parallel: 4 }, { profileId: "p2", count: 9, parallel: 4 }];
  assert.deepEqual(commandOf({ t: "start", profileId: "p1", scope: "signup", count: 12, parallel: 4, profiles }), { t: "start", profileId: "p1", scope: "signup", count: 12, parallel: 4, profiles });
  for (const bad of [
    [],
    "p1,p2",
    [{ profileId: "p1", count: 12, parallel: 4 }, { profileId: "p1", count: 9, parallel: 4 }],
    [{ profileId: "p1", count: -1, parallel: 4 }],
    [{ profileId: "p1", count: 1, parallel: 0 }],
    [{ profileId: "p1", count: 1, parallel: 21 }],
    [{ profileId: "x".repeat(65), count: 1, parallel: 1 }],
    [null],
  ]) {
    assert.equal(commandOf({ t: "start", profileId: "p1", scope: "signup", count: 12, parallel: 4, profiles: bad }), null, JSON.stringify(bad));
  }
});

test("a push subscription is a push service's https address and its two keys", () => {
  const keys = { p256dh: Buffer.alloc(65, 4).toString("base64url"), auth: Buffer.alloc(16, 1).toString("base64url") };
  assert.deepEqual(subscriptionOf({ endpoint: "https://web.push.apple.com/abc", keys, expirationTime: null }), { endpoint: "https://web.push.apple.com/abc", keys });
  assert.equal(subscriptionOf({ endpoint: "https://web.push.apple.com/abc", keys: { ...keys, auth: "short" } }), null);
  assert.equal(subscriptionOf({ endpoint: "https://web.push.apple.com", keys }), null);
});

const record = (fields: Partial<SiteRecord>): SiteRecord => ({ state: "submitted", done: true, reason: "", at: "2026-10-18T10:00:00Z", ...fields });

test("results: accounts made or found, prequalifications' outcomes and quotes, newest first; nothing that needs the user", () => {
  const sites = [
    { id: "a", name: "Acme", kind: "signup" as const },
    { id: "b", name: "Bank", kind: "prequal" as const },
    { id: "c", name: "Cover", kind: "quote" as const },
    { id: "d", name: "Dune", kind: "signup" as const },
    { id: "e", name: "Echo", kind: "signup" as const },
  ];
  const results = resultsOf({
    a: record({ account: "created", at: "2026-10-18T09:00:00Z" }),
    b: record({ prequal: { result: "approved", said: "You're pre-approved" }, at: "2026-10-18T11:00:00Z" }),
    c: record({ at: "2026-10-18T08:00:00Z" }),
    d: record({ state: "parked", done: false, need: "code" }),
    e: record({ account: "existing", at: "2026-10-17T08:00:00Z" }),
  }, sites);
  assert.deepEqual(results.map((r) => [r.site, r.outcome, r.tone]), [["Bank", "Approved", "good"], ["Acme", "Account created", "good"], ["Cover", "Quote asked for", "neutral"], ["Echo", "Account already exists", "neutral"]]);
  assert.equal(results[0]!.said, "You're pre-approved");
});

test("questions: the profile's unanswered ones of sites in the app, never an answer", () => {
  const questions = questionsOf([
    { site: "a", siteName: "Acme", question: "Home park", control: "choice", options: ["North", "South"], answer: "" },
    { site: "a", siteName: "Acme", question: "Answered", control: "text", options: [], answer: "secret answer" },
    { site: "gone", siteName: "Gone", question: "Q", control: "text", options: [], answer: "" },
    { site: "a", siteName: "Acme", question: "Unseen", control: "choice", options: [], answer: "" },
  ], [{ id: "a" }]);
  assert.deepEqual(questions, [{ site: "a", siteName: "Acme", question: "Home park", control: "choice", options: ["North", "South"] }]);
});

test("a scheduled run, and a finished run's notification, as the phone says them", () => {
  const profiles = [{ id: "p1", name: "Sam" }, { id: "p2", name: "Jr" }];
  assert.equal(scheduleWhat({ sections: ["prequal", "signup"], profiles: ["p1"], time: "02:00", repeat: "daily", parallel: 2, savedAt: "" }, profiles), "Prequalification and Sign-ups for Sam, 2 at once");
  const run: YoloRun = { kind: "everything", test: false, startedAt: "2026-10-18T10:00:00Z", endedAt: "2026-10-18T11:00:00Z", stopping: false, sites: [
    { id: "a", name: "A", state: "done", reason: "" },
    { id: "b", name: "B", state: "needs-user", reason: "" },
    { id: "c", name: "C", state: "failed", reason: "" },
    { id: "d", name: "D", state: "done", reason: "" },
  ] };
  assert.deepEqual(finishedSummary(run, "Sam"), { title: "YOLO run finished", body: "Everything for Sam: 2 done, 1 needs you, 1 failed of 4." });
  assert.equal(finishedSummary({ ...run, kind: "signup", sites: [...run.sites, { id: "e", name: "E", state: "queued", reason: "" }] }).body, "Sign-ups: 2 done, 1 needs you, 1 failed of 5. Stopped with 1 not run.");
  // Left for the next run, its platform taking no more sign-ups yet: not stopped.
  const left: YoloRun = { ...run, kind: "signup", leftFor: [{ cause: "Koala is out", until: "2026-10-18T12:00:00Z" }], sites: [...run.sites, { id: "e", name: "E", state: "queued", reason: "" }, { id: "f", name: "F", state: "queued", reason: "" }] };
  assert.equal(finishedSummary(left).body, "Sign-ups: 2 done, 1 needs you, 1 failed of 6. Left 2 for the next run.");
  assert.equal(finishedSummary({ ...left, sites: left.sites.slice(0, 5) }).body, "Sign-ups: 2 done, 1 needs you, 1 failed of 5. Left 1 for the next run.");
});

test("the last YOLO run is the one that ended last: not one going on, a test run, nor a pass over Needs you", () => {
  const run = (kind: YoloRun["kind"], endedAt: string | undefined, extra: Partial<YoloRun> = {}): YoloRun => ({ kind, test: false, startedAt: "2026-10-18T09:00:00Z", stopping: false, sites: [{ id: "a", name: "A", state: "done", reason: "" }], ...(endedAt ? { endedAt } : {}), ...extra });
  const quotes = run("quote", "2026-10-18T10:00:00Z");
  const signups = run("signup", "2026-10-18T11:00:00Z");
  assert.equal(lastEnded([quotes, signups, null, undefined]), signups);
  assert.equal(lastEnded([quotes, run("signup", undefined)]), quotes, "one going on hasn't ended");
  assert.equal(lastEnded([quotes, run("signup", "2026-10-18T12:00:00Z", { test: true }), run("signup", "2026-10-18T12:00:00Z", { attended: true })]), quotes);
  assert.equal(lastEnded([]), null);
  assert.deepEqual(lastRunOf(signups, "Sam"), { summary: "Sign-ups for Sam: 1 done of 1.", endedAt: "2026-10-18T11:00:00Z" });
  assert.equal(lastRunOf(null), null);
});

test("a YOLO run going on: its progress, and each site's step with the profile's values taken out", () => {
  const run: YoloRun = { kind: "signup", test: false, startedAt: "2026-10-18T10:00:00Z", stopping: false, sites: [
    { id: "a", name: "Acme", state: "done", reason: "", startedAt: "2026-10-18T10:00:00Z", endedAt: "2026-10-18T10:01:00Z" },
    { id: "b", name: "Bank", state: "running", reason: "" },
    { id: "c", name: "Cover", state: "queued", reason: "" },
  ] };
  const view = yoloRunning(run, new Map([["b", { siteId: "b", state: "needs-user", message: "Typed sam@example.com into the box" }]]), (m) => m.replace("sam@example.com", "[email]"), Date.parse("2026-10-18T10:02:00Z"));
  assert.deepEqual([view.title, view.total, view.ended, view.done], ["YOLO · Sign-ups", 3, 1, 1]);
  assert.deepEqual(view.now, [{ site: "Bank", step: "Typed [email] into the box", needsYou: true }]);
});
