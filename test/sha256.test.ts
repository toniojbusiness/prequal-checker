// SHA-256 and HMAC-SHA-256 in plain TypeScript (src/shared/sha256.ts), which SRP signs in with on
// the computer and the phone alike: the same as node:crypto's for every length around a block's
// end and its length's, for keys shorter and longer than a block, and FIPS 180-4's own example.
import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { test } from "node:test";
import { toHex, utf8 } from "../src/shared/bytes";
import { hmacSha256, sha256 } from "../src/shared/sha256";

test("FIPS 180-4's examples: abc and the empty message", () => {
  assert.equal(toHex(sha256(utf8("abc"))), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(toHex(sha256(new Uint8Array(0))), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
});

test("every length from 0 to 300 bytes hashes as node:crypto's does", () => {
  for (let length = 0; length <= 300; length++) {
    const data = randomBytes(length);
    assert.equal(toHex(sha256(data)), createHash("sha256").update(data).digest("hex"), `${length} bytes`);
  }
});

test("HMAC with keys of 0 to 130 bytes, past a block, as node:crypto's", () => {
  for (let length = 0; length <= 130; length += 7) {
    const key = randomBytes(length);
    const data = randomBytes(length * 3 + 1);
    assert.equal(toHex(hmacSha256(key, data)), createHmac("sha256", key).update(data).digest("hex"), `a key of ${length} bytes`);
  }
});
