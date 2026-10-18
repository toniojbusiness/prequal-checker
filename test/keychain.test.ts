// A Mac release's vault (src/main/keychain.ts): it encrypts as Electron's safeStorage does, so
// what an earlier version saved opens, and it reads the key through OneProfile Keychain
// (build/mac/keychain/keychain.c), whose answers it tells apart.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { askKeychain, helperOf, keychainVault } from "../src/main/keychain";
import { KEYCHAIN_HELPER, KEYCHAIN_HELPER_CDHASHES } from "../src/main/macSigning";

const mac = process.platform === "darwin";
const dir = mkdtempSync(path.join(tmpdir(), "prequal-keychain-"));

/** What Electron 44's safeStorage.encryptString made of SAVED with --use-mock-keychain, whose keychain password is "mock_password". */
const SAFE_STORAGE = "djEwmNqDs9Wvf1KULpnkqGK120z933McHubKGFFCeMdVozN+c7X4z4NAoiVUakZA+Z14ktAS7GBUcZtnpY3ZZpgljQ==";
const SAVED = '{"firstName":"Sam","note":"Sam Sample’s profile ✓"}';

test("it opens what safeStorage saved, and safeStorage's format is what it saves", () => {
  const vault = keychainVault(Buffer.from("mock_password"));
  assert.equal(vault.decrypt(Buffer.from(SAFE_STORAGE, "base64")), SAVED);
  const sealed = vault.encrypt(SAVED);
  assert.equal(sealed.subarray(0, 3).toString(), "v10");
  // The same key and IV each time, as safeStorage's: what it saves is what safeStorage would have.
  assert.equal(sealed.toString("base64"), SAFE_STORAGE);
});

test("another key, or what isn't encrypted, doesn't open", () => {
  const vault = keychainVault(Buffer.from("AAAAAAAAAAAAAAAAAAAAAA=="));
  assert.equal(vault.decrypt(vault.encrypt("")), "");
  assert.throws(() => keychainVault(Buffer.from("BBBBBBBBBBBBBBBBBBBBBB==")).decrypt(vault.encrypt(SAVED)));
  assert.throws(() => vault.decrypt(Buffer.from(SAVED)), /isn't encrypted with this computer's key/);
});

test("the helper is in the app's Contents/Helpers", () => {
  assert.equal(helperOf("/Applications/OneProfile.app/Contents/MacOS/OneProfile"), `/Applications/OneProfile.app/Contents/Helpers/${KEYCHAIN_HELPER}`);
  assert.equal(helperOf("/usr/local/bin/electron"), null);
});

/** A stand-in for the helper: writes its arguments to args.txt, prints `out` and `err`, and exits with `code`. */
function helper(name: string, code: number, out = "", err = ""): string {
  const file = path.join(dir, name);
  writeFileSync(file, `#!/bin/sh\necho "$@" > "${file}.args"\nprintf '%s' '${out}'\nprintf '%s' '${err}' >&2\nexit ${code}\n`);
  chmodSync(file, 0o755);
  return file;
}

test("its answers are told apart: the key, macOS would ask, a Deny, a caller refused, and any other failure", async () => {
  const key = await askKeychain(helper("key", 0, "c2VjcmV0a2V5MTIzNDU2Nzg="), false);
  assert.deepEqual("key" in key && key.key.toString(), "c2VjcmV0a2V5MTIzNDU2Nzg=");
  assert.equal(readFileSync(path.join(dir, "key.args"), "utf8").trim(), "get --no-prompt");
  await askKeychain(helper("prompt", 0, "k"), true);
  assert.equal(readFileSync(path.join(dir, "prompt.args"), "utf8").trim(), "get", "with a prompt, macOS may ask");
  assert.deepEqual(await askKeychain(helper("ask", 4), false), { problem: "ask", detail: "" });
  assert.deepEqual(await askKeychain(helper("denied", 5), true), { problem: "denied", detail: "" });
  assert.deepEqual(await askKeychain(helper("refused", 3, "", "only OneProfile may ask for its key"), false), { problem: "refused", detail: "only OneProfile may ask for its key" });
  assert.deepEqual(await askKeychain(helper("failed", 6, "", "keychain error -25307"), true), { problem: "failed", detail: "keychain error -25307" });
  assert.deepEqual(await askKeychain(helper("empty", 0), false), { problem: "failed", detail: "OneProfile Keychain gave no key" });
  const missing = await askKeychain(path.join(dir, "none"), false);
  assert.equal("problem" in missing && missing.problem, "failed");
});

const committed = path.resolve("build", "mac", KEYCHAIN_HELPER);

test("the committed helper is the one pinned: its cdhash in each architecture", { skip: !mac }, () => {
  for (const [arch, pinned] of Object.entries(KEYCHAIN_HELPER_CDHASHES)) {
    // codesign prints what it displays to stderr.
    const { stderr } = spawnSync("/usr/bin/codesign", ["--display", "--arch", arch, "--verbose=3", committed], { encoding: "utf8" });
    assert.match(stderr, new RegExp(`^CDHash=${pinned}$`, "m"), arch);
    assert.match(stderr, /^Identifier=com\.oneprofile\.keychain$/m, arch);
  }
});

test("the committed helper gives the key to no caller but OneProfile signed with its identity: not to this test", { skip: !mac }, async () => {
  assert.deepEqual(await askKeychain(committed, false), { problem: "refused", detail: "only OneProfile may ask for its key" });
});
