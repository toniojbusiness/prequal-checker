import assert from "node:assert/strict";
import { test } from "node:test";
import { busyReply, GmailBusy, pollUntil, WAIT_MS, waitWords } from "../src/main/gmail/poll";

/** A clock that moves only as the poll sleeps, keeping what each sleep asked for. */
function clock() {
  let now = 0;
  const sleeps: number[] = [];
  return {
    now: () => now,
    sleeps,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      now += ms;
    },
  };
}

test("looks in Gmail at once, then every 2 s until the email comes", async () => {
  const c = clock();
  let looks = 0;
  const found = await pollUntil(async () => (++looks === 4 ? "123456" : undefined), WAIT_MS, new AbortController().signal, c.sleep, c.now);
  assert.equal(found, "123456");
  assert.deepEqual(c.sleeps, [2000, 2000, 2000]);
});

test("waits 45 seconds for an email, said so in words", () => {
  assert.equal(WAIT_MS, 45_000);
  assert.equal(waitWords(), "45 seconds");
  assert.equal(waitWords(60_000), "1 minute");
  assert.equal(waitWords(3 * 60_000), "3 minutes");
  assert.equal(waitWords(1000), "1 second");
});

test("gives up after the wait's 45 seconds, its last sleep cut to the end", async () => {
  const c = clock();
  let looks = 0;
  const found = await pollUntil(async () => void looks++, WAIT_MS, new AbortController().signal, c.sleep, c.now);
  assert.equal(found, undefined);
  assert.equal(looks, 23);
  assert.equal(c.sleeps.at(-1), 1000);
  assert.equal(c.now(), WAIT_MS);
});

test("waits longer each time Gmail says it is asked too often, and every 2 s again once a look gets through", async () => {
  const c = clock();
  const answers: Array<"busy" | "none" | "code"> = ["busy", "busy", "busy", "none", "busy", "code"];
  const found = await pollUntil(async () => {
    const answer = answers.shift();
    if (answer === "busy") throw new GmailBusy();
    return answer === "code" ? "654321" : undefined;
  }, WAIT_MS, new AbortController().signal, c.sleep, c.now);
  assert.equal(found, "654321");
  assert.deepEqual(c.sleeps, [4000, 8000, 16_000, 2000, 4000]);
});

test("backs off no longer than 30 s, unless Gmail says to wait longer", async () => {
  const c = clock();
  let looks = 0;
  await pollUntil(async () => {
    looks++;
    throw new GmailBusy(looks === 6 ? 45_000 : undefined);
  }, 2 * 60_000 + 30_000, new AbortController().signal, c.sleep, c.now);
  assert.deepEqual(c.sleeps.slice(0, 6), [4000, 8000, 16_000, 30_000, 30_000, 45_000]);
});

test("ends at once on an error that isn't Gmail being busy, and when stopped", async () => {
  const c = clock();
  await assert.rejects(pollUntil(async () => {
    throw new Error("Gmail answered 500");
  }, WAIT_MS, new AbortController().signal, c.sleep, c.now), /answered 500/);
  const stop = new AbortController();
  stop.abort();
  assert.equal(await pollUntil(async () => "code", WAIT_MS, stop.signal, c.sleep, c.now), undefined);
});

test("tells Gmail's too-many-requests answers from its other refusals", () => {
  assert.ok(busyReply(429, "", null) instanceof GmailBusy);
  assert.equal(busyReply(429, "", "7")?.retryAfterMs, 7000);
  assert.equal(busyReply(429, "", "Wed, 21 Oct 2026 07:28:00 GMT")?.retryAfterMs, undefined);
  assert.ok(busyReply(403, JSON.stringify({ error: { errors: [{ reason: "userRateLimitExceeded" }] } }), null) instanceof GmailBusy);
  assert.ok(busyReply(403, JSON.stringify({ error: { errors: [{ reason: "rateLimitExceeded" }] } }), null) instanceof GmailBusy);
  assert.equal(busyReply(403, JSON.stringify({ error: { errors: [{ reason: "insufficientPermissions" }] } }), null), null);
  assert.equal(busyReply(500, "", null), null);
});
