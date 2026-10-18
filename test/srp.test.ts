// SRP-6a as Cognito does it (src/shared/srp.ts), against fixed vectors from AWS's own client
// (test/srp-vectors.json): the multiplier, A, the key a password derives, the claim's signature
// and timestamp, and a device's verifier and key. And both sides of the protocol agreeing.
import assert from "node:assert/strict";
import { test } from "node:test";
import { claimSignature, cognitoTimestamp, derivedKey, deviceSecret, fromHex, g, k, mod, modPow, N, padHex, passwordHash, scrambler, SrpSession } from "../src/shared/srp";
import vectors from "./srp-vectors.json";

test("the group is RFC 3526's 3072-bit prime with g = 2, and k is H(N | g)", () => {
  assert.equal(N.toString(2).length, 3072);
  assert.equal(g, 2n);
  assert.equal(k.toString(16), vectors.k);
});

test("numbers are hashed in their signed hex form: even length, with 00 before a high first byte", () => {
  assert.equal(padHex(0x14n), "14");
  assert.equal(padHex(0xecn), "00ec");
  assert.equal(padHex(0x1abn), "01ab");
  assert.equal(padHex(0x80n), "0080");
  assert.ok(padHex(N).startsWith("00ffffffff"));
  assert.throws(() => padHex(-1n));
});

test("a user's sign-in comes to the reference client's A, key and signature", () => {
  const { user } = vectors;
  const session = new SrpSession(user.poolName, fromHex(user.smallA));
  assert.equal(session.srpA, user.A);
  const key = session.key(user.userId, user.password, user.B, user.saltHex);
  assert.equal(Buffer.from(key).toString("hex"), user.key);
  assert.equal(session.signature(key, user.userId, user.secretBlock, user.timestamp), user.signature);
});

test("a wrong password, salt or user derives another key", () => {
  const { user } = vectors;
  const session = new SrpSession(user.poolName, fromHex(user.smallA));
  for (const [id, password, salt] of [[user.userId, `${user.password}!`, user.saltHex], [user.userId, user.password, `00${user.saltHex.slice(2)}`], ["someone-else", user.password, user.saltHex]] as const) {
    assert.notEqual(Buffer.from(session.key(id, password, user.B, salt)).toString("hex"), user.key);
  }
});

test("a device's verifier and its sign-in come to the reference client's", () => {
  const { device } = vectors;
  const secret = deviceSecret(device.deviceGroupKey, device.deviceKey, device.devicePassword, device.saltHex);
  assert.equal(secret.password, device.devicePassword);
  assert.equal(Buffer.from(secret.verifierConfig.PasswordVerifier, "base64").toString("hex"), device.verifier);
  assert.equal(Buffer.from(secret.verifierConfig.Salt, "base64").toString("hex"), device.saltHex);
  const session = new SrpSession(device.deviceGroupKey, fromHex(device.smallA));
  assert.equal(session.srpA, device.A);
  assert.equal(Buffer.from(session.key(device.deviceKey, device.devicePassword, device.B, device.saltHex)).toString("hex"), device.key);
});

test("a new device gets its own random password and salt each time", () => {
  const one = deviceSecret("-group", "us-east-1_device");
  const two = deviceSecret("-group", "us-east-1_device");
  assert.equal(Buffer.from(one.password, "base64").length, 40);
  assert.notEqual(one.password, two.password);
  assert.notEqual(one.verifierConfig.Salt, two.verifierConfig.Salt);
  assert.notEqual(one.verifierConfig.PasswordVerifier, two.verifierConfig.PasswordVerifier);
});

test("the client and a server holding only the verifier derive the same key, and the server checks the claim", () => {
  const pool = "Pool1";
  const user = "user-1";
  const salt = "a1b2c3d4e5f60718293a4b5c6d7e8f90";
  const verifier = modPow(g, passwordHash(pool, user, "a password", salt));
  const b = fromHex("4f".repeat(128));
  const B = mod(k * verifier + modPow(g, b));
  const client = new SrpSession(pool);
  const clientKey = client.key(user, "a password", B.toString(16), salt);
  const u = scrambler(client.A, B);
  const serverKey = derivedKey(modPow(client.A * modPow(verifier, u), b), u);
  assert.deepEqual(clientKey, serverKey);
  const timestamp = cognitoTimestamp(new Date());
  assert.equal(client.signature(clientKey, user, "c2VjcmV0", timestamp), claimSignature(serverKey, pool, user, "c2VjcmV0", timestamp));
});

test("a B of 0 mod N is refused, as it would give the key away", () => {
  const session = new SrpSession("Pool1");
  for (const B of [0n, N, 2n * N]) assert.throws(() => session.key("user", "password", B.toString(16), "01"), /SRP_B/);
});

test("each session's secret is its own, so its A is", () => {
  assert.notEqual(new SrpSession("Pool1").srpA, new SrpSession("Pool1").srpA);
});

test("the timestamp is Cognito's: UTC, the day unpadded, the time padded", () => {
  assert.equal(cognitoTimestamp(new Date(Date.UTC(2026, 9, 6, 9, 5, 3))), vectors.user.timestamp);
  assert.equal(cognitoTimestamp(new Date(Date.UTC(2026, 11, 31, 23, 59, 59))), "Thu Dec 31 23:59:59 UTC 2026");
  assert.equal(cognitoTimestamp(new Date(Date.UTC(2027, 0, 1, 0, 0, 0))), "Fri Jan 1 00:00:00 UTC 2027");
});
