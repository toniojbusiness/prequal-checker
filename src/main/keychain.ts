import { msg } from "../shared/i18n";
import { type ChildProcess, execFile } from "node:child_process";
import { createCipheriv, createDecipheriv, pbkdf2Sync } from "node:crypto";
import path from "node:path";
import { KEYCHAIN_HELPER } from "./macSigning";
import { bundleOf } from "./macUpdates";
import type { Vault } from "./profiles";

/**
 * A Mac release's vault (main.ts): the key OneProfile's saved data is encrypted with stays where
 * Electron's safeStorage made it, the generic password "prequal-checker Safe Storage" in the
 * user's keychain (identity.ts), but the app reads it through OneProfile Keychain
 * (build/mac/keychain/keychain.c), whose cdhash is the same in every release (macSigning.ts),
 * rather than in its own process, which macOS knows by a cdhash every update changes: so one
 * Always Allow lasts. It encrypts as safeStorage does, so what any earlier version saved opens, and
 * an earlier version opens what this one saves.
 *
 * The helper answers silently first (`--no-prompt`): where macOS would ask, the app says so before
 * it does (keychainScreen.ts), then asks again letting it.
 */

/** Chromium's OSCrypt on a Mac, which safeStorage is: "v10", then AES-128-CBC with a key from PBKDF2-SHA1 of the keychain's password. */
const PREFIX = Buffer.from("v10");
const SALT = "saltysalt";
const ITERATIONS = 1003;
const IV = Buffer.alloc(16, " ");

/** The vault of the key `password` (the keychain item's, as stored): safeStorage's encryption. */
export function keychainVault(password: Buffer): Vault {
  const key = pbkdf2Sync(password, SALT, ITERATIONS, 16, "sha1");
  return {
    encrypt(text) {
      const cipher = createCipheriv("aes-128-cbc", key, IV);
      return Buffer.concat([PREFIX, cipher.update(text, "utf8"), cipher.final()]);
    },
    decrypt(data) {
      // safeStorage gives back what lacks the prefix as it is, unencrypted; nothing saved here ever does.
      if (!data.subarray(0, PREFIX.length).equals(PREFIX)) throw new Error("It isn't encrypted with this computer's key");
      const decipher = createDecipheriv("aes-128-cbc", key, IV);
      return Buffer.concat([decipher.update(data.subarray(PREFIX.length)), decipher.final()]).toString("utf8");
    },
  };
}

/** The Keychain helper of the app whose executable is `execPath` (process.execPath), or null where it is in no app bundle. */
export function helperOf(execPath: string): string | null {
  const bundle = bundleOf(execPath);
  return bundle ? path.join(bundle, "Contents", "Helpers", KEYCHAIN_HELPER) : null;
}

/**
 * What the helper answered: the key, or why not. `ask`: macOS would ask (only without a prompt);
 * `denied`: the user chose Deny, or cancelled; `refused`: the helper refused this app, not
 * OneProfile signed with its identity; `failed`: anything else, in `detail`.
 */
export type KeychainAnswer = { key: Buffer } | { problem: "ask" | "denied" | "refused" | "failed"; detail: string };

/** The helper's exit codes (keychain.c). */
const PROBLEMS: Record<number, "ask" | "denied" | "refused"> = { 3: "refused", 4: "ask", 5: "denied" };

/** A silent answer takes a fraction of a second: one this late isn't coming. */
const SILENT_MS = 30_000;

/** The helpers asking now: one waiting on macOS's question is ended with the app (stopAsking). */
const asking = new Set<ChildProcess>();

/** Ends every helper still asking, as the app quits: its question to the user goes with it. */
export function stopAsking(): void {
  for (const child of asking) child.kill();
}

/**
 * The key, from the helper at `helper`: with `prompt`, macOS may ask the user (as long as they
 * take); without, it answers at once, `ask` where macOS would have asked.
 */
export function askKeychain(helper: string, prompt: boolean): Promise<KeychainAnswer> {
  return new Promise((resolve) => {
    const child = execFile(helper, prompt ? ["get"] : ["get", "--no-prompt"], { encoding: "buffer", maxBuffer: 4096, timeout: prompt ? 0 : SILENT_MS }, (err, stdout, stderr) => {
      asking.delete(child);
      const said = stderr.toString("utf8").trim();
      if (!err) {
        resolve(stdout.length ? { key: stdout } : { problem: "failed", detail: msg("OneProfile Keychain gave no key") });
        return;
      }
      const code = typeof err.code === "number" ? err.code : null;
      const problem = code === null ? undefined : PROBLEMS[code];
      if (problem) resolve({ problem, detail: said });
      else if (err.killed) resolve({ problem: "failed", detail: "macOS didn't answer OneProfile Keychain" });
      else resolve({ problem: "failed", detail: said || (code === null ? err.message : msg("OneProfile Keychain ended with {code}", { code: String(code) })) });
    });
    asking.add(child);
  });
}
