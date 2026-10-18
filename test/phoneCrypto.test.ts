// The phone companion's end-to-end encryption (src/shared/phoneCrypto.ts): a pairing's code read as
// typed; each side's proof of the code, which another code or key fails; both sides coming to the
// same two keys, and a key the backend put in either's place to others; and the boxes, which only
// their pair and direction open, each message acted on once, within its age.
import assert from "node:assert/strict";
import { test } from "node:test";
import { boxKey, CODE_ALPHABET, CODE_LENGTH, codeKey, computerProofOf, MAX_AGE_MS, newPairId, newPairingCode, newPairingKeys, open, PAIR_ID, pairKeysOf, phoneProofOf, PROOF, proofHolds, proofOf, PUBLIC_KEY, readPairingCode, Received, seal, shownCode } from "../src/shared/phoneCrypto";

test("a pairing code is 8 of Crockford's base32 characters, read back however it is typed", () => {
  for (let i = 0; i < 50; i++) {
    const code = newPairingCode();
    assert.equal(code.length, CODE_LENGTH);
    assert.ok([...code].every((c) => CODE_ALPHABET.includes(c)), code);
    assert.equal(readPairingCode(shownCode(code).toLowerCase()), code);
  }
  assert.equal(shownCode("K7QM3XRD"), "K7QM-3XRD");
  assert.equal(readPairingCode(" k7qm-3xrd "), "K7QM3XRD");
  // O reads as 0, and I and L as 1, as Crockford's alphabet has neither.
  assert.equal(readPairingCode("OIL2-3456"), "0112" + "3456");
  for (const bad of ["K7QM3XR", "K7QM3XRDD", "K7QM-3XRU", ""]) assert.equal(readPairingCode(bad), null, bad);
});

test("pair ids and public keys have the shapes the backend checks", async () => {
  assert.match(newPairId(), PAIR_ID);
  assert.notEqual(newPairId(), newPairId());
  assert.match((await newPairingKeys()).publicKey, PUBLIC_KEY);
});

/** A pairing as both sides make it, the computer's code typed on the phone. */
async function pairing(typed?: string) {
  const pairId = newPairId();
  const code = newPairingCode();
  const computer = await newPairingKeys();
  const phone = await newPairingKeys();
  const computerKey = await codeKey(code, pairId);
  const phoneCode = await codeKey(typed ?? code, pairId);
  return { pairId, code, computer, phone, computerKey, phoneCode };
}

test("each side proves the code over the keys so far, and the other checks it", async () => {
  const { pairId, computer, phone, computerKey, phoneCode } = await pairing();
  const computerProof = await proofOf(computerKey, computerProofOf(pairId, computer.publicKey));
  assert.match(computerProof, PROOF);
  assert.ok(await proofHolds(phoneCode, computerProofOf(pairId, computer.publicKey), computerProof));
  const phoneProof = await proofOf(phoneCode, phoneProofOf(pairId, computer.publicKey, phone.publicKey));
  assert.ok(await proofHolds(computerKey, phoneProofOf(pairId, computer.publicKey, phone.publicKey), phoneProof));
  // A key put in the computer's place, or the phone's, fails its proof.
  const other = await newPairingKeys();
  assert.equal(await proofHolds(phoneCode, computerProofOf(pairId, other.publicKey), computerProof), false);
  assert.equal(await proofHolds(computerKey, phoneProofOf(pairId, computer.publicKey, other.publicKey), phoneProof), false);
  // Another pairing's id, or what isn't a proof.
  assert.equal(await proofHolds(phoneCode, computerProofOf(newPairId(), computer.publicKey), computerProof), false);
  assert.equal(await proofHolds(phoneCode, computerProofOf(pairId, computer.publicKey), "not a proof"), false);
});

test("another code fails the computer's proof", async () => {
  const { pairId, computer, computerKey, phoneCode } = await pairing("00000000");
  const proof = await proofOf(computerKey, computerProofOf(pairId, computer.publicKey));
  assert.equal(await proofHolds(phoneCode, computerProofOf(pairId, computer.publicKey), proof), false);
});

test("both sides come to the same two keys, one each way, and a key in the middle to others", async () => {
  const { pairId, computer, phone, computerKey, phoneCode } = await pairing();
  const atComputer = await pairKeysOf(computer, phone.publicKey, pairId, computerKey, computer.publicKey, phone.publicKey);
  const atPhone = await pairKeysOf(phone, computer.publicKey, pairId, phoneCode, computer.publicKey, phone.publicKey);
  assert.deepEqual(atComputer, atPhone);
  assert.notEqual(atComputer.c2p, atComputer.p2c);
  // The backend's own key, in the phone's place: the computer's keys aren't the phone's.
  const middle = await newPairingKeys();
  const fooled = await pairKeysOf(computer, middle.publicKey, pairId, computerKey, computer.publicKey, middle.publicKey);
  assert.notEqual(fooled.c2p, atPhone.c2p);
  await assert.rejects(pairKeysOf(computer, "not a key", pairId, computerKey, computer.publicKey, phone.publicKey));
});

test("a box opens only with its key, for its pair and direction, and says its message's id and time", async () => {
  const { pairId, computer, phone, computerKey } = await pairing();
  const keys = await pairKeysOf(computer, phone.publicKey, pairId, computerKey, computer.publicKey, phone.publicKey);
  const c2p = await boxKey(keys.c2p);
  const p2c = await boxKey(keys.p2c);
  const box = await seal(c2p, pairId, "c2p", { t: "state", running: null }, 1_000);
  const opened = await open(c2p, pairId, "c2p", box);
  assert.equal(opened?.t, "state");
  assert.equal(opened?.at, 1_000);
  assert.match(opened?.id ?? "", /^[0-9a-f]{24}$/);
  assert.equal(await open(p2c, pairId, "c2p", box), null, "the other direction's key");
  assert.equal(await open(c2p, pairId, "p2c", box), null, "sent back the other way");
  assert.equal(await open(c2p, newPairId(), "c2p", box), null, "another pair");
  const flipped = `${box.slice(0, 30)}${box[30] === "A" ? "B" : "A"}${box.slice(31)}`;
  assert.equal(await open(c2p, pairId, "c2p", flipped), null, "a byte changed");
  assert.equal(await open(c2p, pairId, "c2p", "short"), null);
  await assert.rejects(seal(c2p, pairId, "c2p", { t: "big", text: "x".repeat(40_000) }), /too big/);
});

test("a message is acted on once, and only within its age either way", () => {
  let now = 10 * MAX_AGE_MS;
  const received = new Received(() => now);
  const message = { id: "a".repeat(24), at: now, t: "stop" };
  assert.equal(received.fresh(message), true);
  assert.equal(received.fresh(message), false, "the same again: a replay");
  assert.equal(received.fresh({ ...message, id: "b".repeat(24), at: now - MAX_AGE_MS - 1 }), false, "too old");
  assert.equal(received.fresh({ ...message, id: "c".repeat(24), at: now + MAX_AGE_MS + 1 }), false, "from too far ahead");
  now += 3 * MAX_AGE_MS;
  // Long past its age, it is forgotten, and too old to take anyway.
  assert.equal(received.fresh(message), false);
});
