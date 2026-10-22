import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { WhatsNewView } from "../shared/types";
import { olderThan } from "./api/updateGate";
import { RELEASE_NOTES, type ReleaseNotes } from "./releaseNotes";

/**
 * "What's new" (src/renderer/whatsNew.ts): the notes of the newest versions up to this one
 * (releaseNotes.ts, RECENT of them), shown once on the first start of a version with notes not
 * yet seen, then on request; and Version history, every version's up to this one.
 *
 * The last version shown, or started with nothing to show, is kept in userData's SEEN_FILE. A
 * folder with none is a fresh install, which shows nothing, unless the app was used there before
 * (USED_BEFORE): a version from before What's new, which kept no record, so this version's notes
 * show. Written only once the notes have shown, so a start that closed on the sign-in screen
 * shows them at the next.
 */

export const SEEN_FILE = "whats-new.json";

/** What an app from before What's new leaves in userData: its sign-in, its computer's id, its window's place. */
export const USED_BEFORE = ["auth.json", "installation.json", "window.json"];

/** How many versions' notes What's new shows, newest first. */
export const RECENT = 3;

/** `version` without a pre-release (1.2.10-test.1 is 1.2.10), whose notes it shows. */
function release(version: string): string {
  return version.replace(/-.*$/, "");
}

/** `version`'s notes, a pre-release's those of its version; null where it has none. */
export function notesFor(version: string, all: readonly ReleaseNotes[] = RELEASE_NOTES): ReleaseNotes | null {
  return all.find((entry) => entry.version === release(version)) ?? null;
}

/** The notes What's new shows at `current`: the newest RECENT versions' up to its own, newest first, those without notes skipped. */
export function recentNotes(current: string, all: readonly ReleaseNotes[] = RELEASE_NOTES): ReleaseNotes[] {
  return all.filter((entry) => !olderThan(release(current), entry.version)).slice(0, RECENT);
}

/** Version history at `current`: every version's notes up to its own, newest first. */
export function historyNotes(current: string, all: readonly ReleaseNotes[] = RELEASE_NOTES): ReleaseNotes[] {
  return all.filter((entry) => !olderThan(release(current), entry.version));
}

/**
 * The notes not yet seen as `current` starts, newest first: those of every version after `seen` up to
 * `current`'s. With nothing seen, none for a fresh install, and `current`'s alone where an older
 * version was used (`usedBefore`), as it kept no record of which.
 */
export function unseenNotes(current: string, seen: string | null, usedBefore: boolean, all: readonly ReleaseNotes[] = RELEASE_NOTES): ReleaseNotes[] {
  if (seen === null) {
    const notes = usedBefore ? notesFor(current, all) : null;
    return notes ? [notes] : [];
  }
  return all.filter((entry) => olderThan(seen, entry.version) && !olderThan(release(current), entry.version));
}

/** The version kept in `folder`'s SEEN_FILE, or null. */
export function readSeen(folder: string): string | null {
  try {
    const { version } = JSON.parse(readFileSync(path.join(folder, SEEN_FILE), "utf8")) as { version?: unknown };
    return typeof version === "string" ? version : null;
  } catch {
    return null;
  }
}

/** Whether `folder` holds what an older version leaves there. */
export function usedBefore(folder: string, exists: (file: string) => boolean): boolean {
  return USED_BEFORE.some((name) => exists(path.join(folder, name)));
}

/** This start's What's new, from what `folder` held as it began (`usedBefore`, read before the app writes anything there). */
export class WhatsNew {
  private readonly unseen: ReleaseNotes[];

  constructor(
    private readonly folder: string,
    private readonly version: string,
    wasUsed: boolean,
    private readonly log: (line: string) => void,
  ) {
    const seen = readSeen(folder);
    this.unseen = unseenNotes(version, seen, wasUsed);
    // Nothing to show: kept now, so a later version shows only what came after this one.
    if (!this.unseen.length && seen !== version) this.record();
  }

  view(): WhatsNewView {
    return { version: this.version, recent: recentNotes(this.version), history: historyNotes(this.version), unseen: this.unseen.length > 0 };
  }

  /** The notes have shown: they don't again at the next start. */
  seen(): void {
    if (!this.unseen.length) return;
    this.unseen.length = 0;
    this.record();
  }

  private record(): void {
    try {
      writeFileSync(path.join(this.folder, SEEN_FILE), JSON.stringify({ version: this.version }));
    } catch (err) {
      this.log(`WHATS NEW couldn't keep the version seen: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
