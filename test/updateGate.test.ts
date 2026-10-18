import assert from "node:assert/strict";
import { test } from "node:test";
import { olderThan, type UpdateRequired, UpdateGate } from "../src/main/api/updateGate";

// Whether the backend still serves this version of the app (src/main/api/updateGate.ts): GET
// /health's minimum or a 426 update_required say an update is required; a minimum at or below this
// version, or none, says it isn't.

test("versions compare as the backend compares them: numbers, a prerelease before its version, anything else older than any", () => {
  assert.ok(olderThan("1.2.2", "1.3.0"));
  assert.ok(olderThan("1.9.0", "1.10.0"));
  assert.ok(!olderThan("1.3.0", "1.3.0"));
  assert.ok(!olderThan("2.0.0", "1.99.0"));
  assert.ok(olderThan("1.3.0-beta.1", "1.3.0"));
  assert.ok(!olderThan("1.3.1-beta.1", "1.3.0"));
  assert.ok(olderThan("unknown", "0.0.1"));
  assert.ok(!olderThan("1.2.2", "not a version"));
});

function gate(appVersion = "1.2.2") {
  const told: Array<UpdateRequired | null> = [];
  let rechecks = 0;
  const subject = new UpdateGate({ appVersion, recheck: async () => void rechecks++, everyMs: 20 });
  subject.onChange((required) => told.push(required));
  return { subject, told, rechecks: () => rechecks };
}

test("GET /health's minimum above this version requires an update; at or below it, or none, doesn't", () => {
  const { subject, told } = gate();
  subject.told(null);
  subject.told("1.2.2");
  subject.told("1.0.0");
  assert.equal(subject.current(), null);
  assert.deepEqual(told, [], "nothing changed");
  subject.told("1.3.0");
  assert.deepEqual(subject.current(), { minimumVersion: "1.3.0" });
  subject.told("1.3.0");
  subject.told(null);
  assert.equal(subject.current(), null);
  assert.deepEqual(told, [{ minimumVersion: "1.3.0" }, null]);
});

test("a 426 update_required requires an update, with the minimum it names where it is a version", () => {
  const { subject } = gate();
  subject.refused("1.4.0");
  assert.deepEqual(subject.current(), { minimumVersion: "1.4.0" });
  const other = gate();
  other.subject.refused(undefined);
  assert.deepEqual(other.subject.current(), { minimumVersion: null });
  other.subject.told(null);
  assert.equal(other.subject.current(), null, "a minimum taken back lets it go on");
});

test("while an update is required GET /health is asked again now and then, and no more once it isn't", async () => {
  const { subject, rechecks } = gate();
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(rechecks(), 0);
  subject.told("9.0.0");
  // Twice, every 20 ms: waited for rather than slept on, as a loaded machine's timers run late.
  for (const started = Date.now(); rechecks() < 2 && Date.now() - started < 2000; ) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(rechecks() >= 2, String(rechecks()));
  subject.told(null);
  const after = rechecks();
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(rechecks(), after);
});
