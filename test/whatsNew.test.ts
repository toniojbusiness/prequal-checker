// What's new (src/main/whatsNew.ts): which versions' notes show as a version starts, what is kept
// of them in userData, and that the version packaged has its notes.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { RELEASE_NOTES } from "../src/main/releaseNotes";
import { notesFor, readSeen, SEEN_FILE, unseenNotes, usedBefore, WhatsNew } from "../src/main/whatsNew";
import { olderThan } from "../src/main/api/updateGate";

const NOTES = [
  { version: "1.3.0", notes: ["Three"] },
  { version: "1.2.11", notes: ["Two"] },
  { version: "1.2.10", notes: ["One"] },
];

const versions = (notes: { version: string }[]) => notes.map((n) => n.version);

test("the version packaged has its notes, which the release script also checks", () => {
  const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
  const notes = notesFor(version);
  assert.ok(notes, `package.json's ${version} has no notes in src/main/releaseNotes.ts`);
  assert.ok(notes.notes.length > 0, `${version}'s notes are empty`);
});

test("the notes are newest first, a version each, in a few plain lines for customers", () => {
  for (const [i, entry] of RELEASE_NOTES.entries()) {
    assert.match(entry.version, /^\d+\.\d+\.\d+$/, `${entry.version} is a version as package.json's, without a pre-release`);
    if (i > 0) assert.ok(olderThan(entry.version, RELEASE_NOTES[i - 1]!.version), `${entry.version} is listed after ${RELEASE_NOTES[i - 1]!.version}, which is older`);
    assert.ok(entry.notes.length >= 1 && entry.notes.length <= 8, `${entry.version} has ${entry.notes.length} notes: one to eight`);
    for (const note of entry.notes) {
      assert.ok(note.length <= 220, `${entry.version}: "${note}" is long for a line`);
      assert.doesNotMatch(note, /—|#\d|\bPR\b|pull request|backend|workflow|staging|\bdev\b|Lambda|Cognito|DynamoDB|CloudFront|\bS3\b|\.ts\b|\.md\b/i, `${entry.version}: "${note}" says something internal`);
    }
  }
});

test("a pre-release shows its version's notes; a version without any has none", () => {
  assert.equal(notesFor("1.2.11", NOTES)?.notes[0], "Two");
  assert.equal(notesFor("1.2.11-test.1", NOTES)?.notes[0], "Two");
  assert.equal(notesFor("1.2.12", NOTES), null);
});

test("a fresh install shows nothing; an update from a version before What's new shows this version's notes", () => {
  assert.deepEqual(unseenNotes("1.2.11", null, false, NOTES), []);
  assert.deepEqual(versions(unseenNotes("1.2.11", null, true, NOTES)), ["1.2.11"]);
  assert.deepEqual(unseenNotes("1.2.12", null, true, NOTES), [], "a version without notes shows none");
});

test("an update shows the notes of every version since the last seen, newest first, and the same version none", () => {
  assert.deepEqual(versions(unseenNotes("1.2.11", "1.2.10", true, NOTES)), ["1.2.11"]);
  assert.deepEqual(versions(unseenNotes("1.3.0", "1.2.10", true, NOTES)), ["1.3.0", "1.2.11"]);
  assert.deepEqual(versions(unseenNotes("1.3.0", "1.2.9", false, NOTES)), ["1.3.0", "1.2.11", "1.2.10"]);
  assert.deepEqual(unseenNotes("1.2.11", "1.2.11", true, NOTES), []);
  assert.deepEqual(unseenNotes("1.2.10", "1.2.11", true, NOTES), [], "going back shows nothing");
  assert.deepEqual(versions(unseenNotes("1.2.11-test.2", "1.2.10", true, NOTES)), ["1.2.11"], "a pre-release shows its version's");
});

test("a start with nothing to show keeps its version at once; one with notes keeps it once they have shown", () => {
  const folder = mkdtempSync(path.join(tmpdir(), "prequal-whats-new-"));
  const lines: string[] = [];
  try {
    const exists = (file: string) => existsSync(file);
    assert.equal(usedBefore(folder, exists), false);
    const fresh = new WhatsNew(folder, "1.2.10", usedBefore(folder, exists), (line) => lines.push(line));
    assert.deepEqual(fresh.view().unseen, []);
    assert.equal(readSeen(folder), "1.2.10", "a fresh install keeps its version");

    rmSync(path.join(folder, SEEN_FILE));
    writeFileSync(path.join(folder, "auth.json"), "{}");
    assert.equal(usedBefore(folder, exists), true, "an older version's sign-in");
    const version = RELEASE_NOTES[0]!.version;
    const updated = new WhatsNew(folder, version, true, (line) => lines.push(line));
    assert.deepEqual(versions(updated.view().unseen), [version]);
    assert.equal(updated.view().notes?.version, version);
    assert.equal(readSeen(folder), null, "nothing kept before the notes show");
    updated.seen();
    assert.deepEqual(updated.view().unseen, []);
    assert.equal(readSeen(folder), version);
    assert.deepEqual(new WhatsNew(folder, version, true, (line) => lines.push(line)).view().unseen, [], "the next start shows nothing");

    writeFileSync(path.join(folder, SEEN_FILE), "not json");
    assert.equal(readSeen(folder), null, "a record that can't be read is none");
    assert.deepEqual(lines, []);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
