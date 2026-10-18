// Web Push from the computer (src/main/phone/webPush.ts): a notification encrypted for the phone's
// browser as RFC 8291 says, to its appendix's own example, and opened again as a browser opens one;
// its VAPID signature (RFC 8292) checked with the pair's public key; and sent only to a push service.
import assert from "node:assert/strict";
import { createDecipheriv, createECDH, createHmac, createPublicKey, verify } from "node:crypto";
import { test } from "node:test";
import { encrypt, isPushEndpoint, newVapidKeys, push, type Subscription, vapidAuthorization } from "../src/main/phone/webPush";

/** RFC 8291's Appendix A: the application server's and the user agent's keys, the salt and auth secret, and the message it encrypts to. */
const RFC = {
  plaintext: "When I grow up, I want to be a watermelon",
  asPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  uaPrivate: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94",
  uaPublic: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  body: "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};

const b = (text: string) => Buffer.from(text, "base64url");

/** Opens an aes128gcm message as the user agent does (RFC 8291 section 3.4), with its private key and auth secret. */
function decrypt(body: Buffer, uaPrivate: Buffer, auth: Buffer): string {
  const salt = body.subarray(0, 16);
  const idlen = body[20]!;
  const serverKey = body.subarray(21, 21 + idlen);
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(uaPrivate);
  const secret = ecdh.computeSecret(serverKey);
  const hmac = (key: Buffer, data: Buffer) => createHmac("sha256", key).update(data).digest();
  const ikm = hmac(hmac(auth, secret), Buffer.concat([Buffer.from("WebPush: info\0"), ecdh.getPublicKey(), serverKey, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const decipher = createDecipheriv("aes-128-gcm", hmac(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01")).subarray(0, 16), hmac(prk, Buffer.from("Content-Encoding: nonce\0\x01")).subarray(0, 12));
  const sealed = body.subarray(21 + idlen);
  decipher.setAuthTag(sealed.subarray(sealed.length - 16));
  const plain = Buffer.concat([decipher.update(sealed.subarray(0, sealed.length - 16)), decipher.final()]);
  assert.equal(plain.at(-1), 2, "one record, the last");
  return plain.subarray(0, -1).toString();
}

test("RFC 8291's example encrypts to the RFC's own message", () => {
  const subscription: Subscription = { endpoint: "https://push.example.net/push/JzLQ3raZJfFBR0aqvOMsLrt54w4rJUsV", keys: { p256dh: RFC.uaPublic, auth: RFC.auth } };
  const body = encrypt(Buffer.from(RFC.plaintext), subscription, b(RFC.salt), b(RFC.asPrivate));
  assert.equal(body.toString("base64url"), RFC.body);
  assert.equal(decrypt(body, b(RFC.uaPrivate), b(RFC.auth)), RFC.plaintext);
});

test("each notification has its own salt and key, and only the browser's private key opens it", () => {
  const browser = createECDH("prime256v1");
  browser.generateKeys();
  const auth = Buffer.alloc(16, 7);
  const subscription: Subscription = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh: browser.getPublicKey().toString("base64url"), auth: auth.toString("base64url") } };
  const one = encrypt(Buffer.from('{"title":"YOLO run finished"}'), subscription);
  const two = encrypt(Buffer.from('{"title":"YOLO run finished"}'), subscription);
  assert.notEqual(one.toString("hex"), two.toString("hex"));
  assert.equal(decrypt(one, browser.getPrivateKey(), auth), '{"title":"YOLO run finished"}');
  const other = createECDH("prime256v1");
  other.generateKeys();
  assert.throws(() => decrypt(one, other.getPrivateKey(), auth));
  assert.throws(() => encrypt(Buffer.from("x"), { ...subscription, keys: { p256dh: "short", auth: subscription.keys.auth } }));
});

test("the VAPID header is a JWT for the push service's origin, 12 hours, signed with the pair's key", () => {
  const keys = newVapidKeys();
  const header = vapidAuthorization("https://web.push.apple.com/QGuQyavXutnMH...", keys, "https://example.cloudfront.net/phone/", 1_800_000_000_000);
  const match = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header)!;
  assert.ok(match);
  assert.equal(match[4], keys.publicKey);
  assert.deepEqual(JSON.parse(b(match[1]!).toString()), { typ: "JWT", alg: "ES256" });
  assert.deepEqual(JSON.parse(b(match[2]!).toString()), { aud: "https://web.push.apple.com", exp: 1_800_000_000 + 12 * 3600, sub: "https://example.cloudfront.net/phone/" });
  const point = b(keys.publicKey);
  const publicKey = createPublicKey({ key: { kty: "EC", crv: "P-256", x: point.subarray(1, 33).toString("base64url"), y: point.subarray(33).toString("base64url") }, format: "jwk" });
  assert.ok(verify("sha256", Buffer.from(`${match[1]}.${match[2]}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, b(match[3]!)));
});

test("notifications go to the browsers' push services alone", async () => {
  for (const ok of ["https://fcm.googleapis.com/fcm/send/abc", "https://web.push.apple.com/abc", "https://api.push.apple.com/3/device/x", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://wns2-par02p.notify.windows.com/w/?token=x"]) assert.ok(isPushEndpoint(ok), ok);
  for (const bad of ["http://fcm.googleapis.com/fcm/send/abc", "https://fcm.googleapis.com:8443/x", "https://evil.example/fcm.googleapis.com", "https://push.apple.com.evil.example/x", "https://user@fcm.googleapis.com/x", "not a url"]) assert.ok(!isPushEndpoint(bad), bad);
  const browser = createECDH("prime256v1");
  browser.generateKeys();
  const keys = { p256dh: browser.getPublicKey().toString("base64url"), auth: Buffer.alloc(16, 1).toString("base64url") };
  const sent: Array<{ url: string; init: RequestInit }> = [];
  const answer = (status: number) => (async (url: string, init: RequestInit) => {
    sent.push({ url, init });
    return new Response(null, { status });
  }) as unknown as typeof fetch;
  assert.equal(await push({ endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys }, { title: "t" }, newVapidKeys(), "https://example/phone/", answer(201)), "sent");
  const headers = sent[0]!.init.headers as Record<string, string>;
  assert.equal(headers["content-encoding"], "aes128gcm");
  assert.equal(headers.ttl, "86400");
  assert.match(headers.authorization!, /^vapid t=/);
  assert.equal(await push({ endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys }, { title: "t" }, newVapidKeys(), "https://example/phone/", answer(410)), "gone");
  await assert.rejects(push({ endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys }, { title: "t" }, newVapidKeys(), "https://example/phone/", answer(500)), /500/);
  await assert.rejects(push({ endpoint: "https://evil.example/x", keys }, { title: "t" }, newVapidKeys(), "https://example/phone/", answer(201)), /push service/);
});
