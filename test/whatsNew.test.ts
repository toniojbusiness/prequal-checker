// What's new (src/main/whatsNew.ts): which versions' notes show as a version starts, what is kept
// of them in userData, and that the version packaged has its notes, as has every version before it
// in Version history.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { RELEASE_NOTES } from "../src/main/releaseNotes";
import { historyNotes, notesFor, readSeen, recentNotes, SEEN_FILE, unseenNotes, usedBefore, WhatsNew } from "../src/main/whatsNew";
import { olderThan } from "../src/main/api/updateGate";
import { dateOf } from "../src/renderer/whatsNew";

/** `version`'s notes, `note` alone. */
const n = (version: string, note: string) => ({ version, date: "2026-10-15", notes: [note] });

const NOTES = [n("1.3.0", "Three"), n("1.2.11", "Two"), n("1.2.10", "One")];

/** The first version released to customers, where Version history begins. */
const FIRST = "1.2.4";

/** Versions made but never released to customers, so without notes: 1.3.6 went to staging alone, 1.3.7 replacing it. */
const NEVER_RELEASED = new Set(["1.3.6"]);

/** The version made after `version`: its next patch, minor or major, as `next` is, past any never released. */
function follows(next: string, version: string): boolean {
  const [major, minor, patch] = version.split(".").map(Number) as [number, number, number];
  const after = [`${major}.${minor}.${patch + 1}`, `${major}.${minor + 1}.0`, `${major + 1}.0.0`];
  return after.includes(next) || after.some((skipped) => NEVER_RELEASED.has(skipped) && follows(next, skipped));
}

const versions = (notes: { version: string }[]) => notes.map((n) => n.version);

test("the version packaged has its notes, which the release script also checks", () => {
  const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
  const notes = notesFor(version);
  assert.ok(notes, `package.json's ${version} has no notes in src/main/releaseNotes.ts`);
  assert.ok(notes.notes.length > 0, `${version}'s notes are empty`);
});

test("every version released to customers, from the first to the one packaged, has its notes and date", () => {
  const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
  assert.equal(RELEASE_NOTES[0]!.version, version.replace(/-.*$/, ""), "the newest notes are the version packaged's");
  assert.equal(RELEASE_NOTES.at(-1)!.version, FIRST, `Version history begins at ${FIRST}, the first version released`);
  for (const [i, entry] of RELEASE_NOTES.entries()) {
    assert.match(entry.date, /^\d{4}-\d{2}-\d{2}$/, `${entry.version}'s date is YYYY-MM-DD`);
    assert.equal(new Date(`${entry.date}T00:00:00Z`).toISOString().slice(0, 10), entry.date, `${entry.version}'s date ${entry.date} is a day`);
    const newer = RELEASE_NOTES[i - 1];
    if (!newer) continue;
    assert.ok(follows(newer.version, entry.version), `a version between ${entry.version} and ${newer.version} has no notes`);
    assert.ok(entry.date <= newer.date, `${entry.version} (${entry.date}) is dated after ${newer.version} (${newer.date})`);
  }
  assert.deepEqual(historyNotes(version), RELEASE_NOTES, "Version history shows them all");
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

test("What's new shows the newest three versions' notes up to this one, newest first", () => {
  const all = [n("1.4.0", "Four"), ...NOTES, n("1.2.9", "Zero")];
  assert.deepEqual(versions(recentNotes("1.4.0", all)), ["1.4.0", "1.3.0", "1.2.11"]);
  assert.deepEqual(versions(recentNotes("1.3.0", all)), ["1.3.0", "1.2.11", "1.2.10"], "none newer than this version");
  assert.deepEqual(versions(recentNotes("1.3.1", all)), ["1.3.0", "1.2.11", "1.2.10"], "a version without notes skipped");
  assert.deepEqual(versions(recentNotes("1.4.0-test.1", all)), ["1.4.0", "1.3.0", "1.2.11"], "a pre-release as its version");
  assert.deepEqual(versions(recentNotes("1.2.10", all)), ["1.2.10", "1.2.9"], "fewer where there are fewer");
  assert.deepEqual(recentNotes("1.2.8", all), []);
});

test("Version history shows every version's notes up to this one, newest first, each dated", () => {
  const all = [n("1.4.0", "Four"), ...NOTES];
  assert.deepEqual(versions(historyNotes("1.4.0", all)), ["1.4.0", "1.3.0", "1.2.11", "1.2.10"]);
  assert.deepEqual(versions(historyNotes("1.3.1-test.1", all)), ["1.3.0", "1.2.11", "1.2.10"], "none newer than this version");
  assert.deepEqual(historyNotes("1.2.9", all), []);
  assert.equal(dateOf("2026-10-21"), "October 21, 2026");
  assert.equal(dateOf("2026-01-01"), "January 1, 2026", "the day itself, whatever the time zone");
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
    assert.equal(fresh.view().unseen, false);
    assert.equal(readSeen(folder), "1.2.10", "a fresh install keeps its version");

    rmSync(path.join(folder, SEEN_FILE));
    writeFileSync(path.join(folder, "auth.json"), "{}");
    assert.equal(usedBefore(folder, exists), true, "an older version's sign-in");
    const version = RELEASE_NOTES[0]!.version;
    const updated = new WhatsNew(folder, version, true, (line) => lines.push(line));
    assert.equal(updated.view().unseen, true);
    assert.equal(updated.view().recent[0]?.version, version);
    assert.equal(readSeen(folder), null, "nothing kept before the notes show");
    updated.seen();
    assert.equal(updated.view().unseen, false);
    assert.equal(readSeen(folder), version);
    assert.equal(new WhatsNew(folder, version, true, (line) => lines.push(line)).view().unseen, false, "the next start shows nothing");

    writeFileSync(path.join(folder, SEEN_FILE), "not json");
    assert.equal(readSeen(folder), null, "a record that can't be read is none");
    assert.deepEqual(lines, []);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
