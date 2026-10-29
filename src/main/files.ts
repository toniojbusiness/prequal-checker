import { msg } from "../shared/i18n";
import { randomBytes } from "node:crypto";
import { closeSync, fsyncSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";

/**
 * Writing the app's own records safely: whole or not at all, and one process at a time where
 * several write the same file (the app, a spool runner and command-line runs share userData).
 */

/** Waits `ms` without giving up the thread: the writes here are synchronous, and short. */
function pause(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Renames `from` over `to`, retrying a few times where Windows refuses it for a moment (a virus
 * scanner or the search indexer holding `to` open answers EPERM, EACCES or EBUSY).
 */
function renameOver(from: string, to: string): void {
  for (let attempt = 0; ; attempt++) {
    try {
      renameSync(from, to);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (attempt >= 9 || !(code === "EPERM" || code === "EACCES" || code === "EBUSY")) throw err;
      pause(50 * (attempt + 1));
    }
  }
}

/**
 * Writes `file` whole or not at all: to a temp file of this write's own (two processes writing at
 * once never share one), flushed to the disk, then renamed over it. A write that fails, a full disk
 * included, leaves `file` as it was and throws.
 */
export function writeAtomic(file: string, data: string | Buffer, mode = 0o600): void {
  const temp = `${file}.${process.pid}-${randomBytes(4).toString("hex")}.tmp`;
  try {
    const fd = openSync(temp, "w", mode);
    try {
      writeSync(fd, typeof data === "string" ? Buffer.from(data) : data);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameOver(temp, file);
  } catch (err) {
    rmSync(temp, { force: true });
    throw err;
  }
}

/** Whether process `pid` still runs. */
export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

export interface LockOptions {
  /** How long to wait for another process's lock before `onTimeout`. */
  waitMs?: number;
  /** A lock older than this is let go even if its process still runs: the work it guards takes moments. */
  staleMs?: number;
  /** What happens once `waitMs` has passed: throw why (the default), or go on without the lock. */
  onTimeout?: "throw" | "proceed";
  /** The error thrown on a timeout. */
  message?: string;
}

/**
 * Runs `work` holding the lock file `lock`, so processes sharing a file read, change and write it
 * one at a time. A lock whose process is gone, or that is older than `staleMs`, is let go.
 */
export function withLock<T>(lock: string, work: () => T, options: LockOptions = {}): T {
  const { waitMs = 10_000, staleMs = Infinity, onTimeout = "throw", message = `${lock} has been held for ${waitMs / 1000} s` } = options;
  const deadline = Date.now() + waitMs;
  let held = false;
  for (;;) {
    try {
      writeFileSync(lock, String(process.pid), { flag: "wx", mode: 0o600 });
      held = true;
      break;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") {
        // A lock that can't be made (a read-only folder) guards nothing: the write then says why.
        if (onTimeout === "proceed") break;
        throw err;
      }
    }
    let holder = 0;
    let age = 0;
    try {
      holder = Number(readFileSync(lock, "utf8"));
      age = Date.now() - statSync(lock).mtimeMs;
    } catch {
      continue;
    }
    // One whose process is gone, or that was never written (its process ended at once), is let go.
    if ((holder > 0 ? !alive(holder) : age > 10_000) || age > staleMs) {
      rmSync(lock, { force: true });
      continue;
    }
    if (Date.now() > deadline) {
      if (onTimeout === "proceed") break;
      throw new Error(message);
    }
    pause(20);
  }
  try {
    return work();
  } finally {
    if (held) rmSync(lock, { force: true });
  }
}

/**
 * Reads, changes and writes a record shared between processes: with its lock held, so no other
 * process's change made meanwhile is written over. A lock held past a few seconds (a process
 * stuck) is let go rather than losing the change.
 */
export function updateShared<T>(file: string, work: () => T): T {
  return withLock(`${file}.lock`, work, { waitMs: 5000, staleMs: 30_000, onTimeout: "proceed" });
}

/** A file's identity as last written: its time and size, to tell when another process changed it. */
export function stamp(file: string): string {
  try {
    const { mtimeMs, size } = statSync(file);
    return `${mtimeMs}:${size}`;
  } catch {
    return "";
  }
}

/** Why a write failed, in words for the user: a full disk, a folder they can't write to, or the error. */
export function whyNotSaved(err: unknown): string {
  const code = (err as NodeJS.ErrnoException | null)?.code;
  if (code === "ENOSPC") return msg("the disk is full");
  if (code === "EDQUOT") return msg("the disk quota is used up");
  if (code === "EROFS") return msg("the disk is read-only");
  if (code === "EACCES" || code === "EPERM") return msg("the app isn't allowed to write there");
  return err instanceof Error ? err.message : String(err);
}
