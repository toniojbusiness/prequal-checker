import { createCipheriv, createECDH, createHmac, createPrivateKey, randomBytes, sign } from "node:crypto";

/**
 * Web Push, sent from the computer (docs/aws-architecture.md, "The phone companion, as built"):
 * the one notification the phone gets, that a YOLO run finished, goes from this computer straight
 * to the phone's push service (Apple's, Google's, Mozilla's, Microsoft's), which delivers it to the
 * phone app's service worker even while the app is closed. The backend has no part in it: no push
 * subscription reaches it, and the pair's own VAPID key, made here at pairing, never leaves this
 * computer. The message is encrypted for the phone's browser alone (RFC 8291, aes128gcm), and
 * signed as the pair's (RFC 8292, VAPID), so the push service can read none of it either.
 */

/** A pair's VAPID key: its public key (an uncompressed P-256 point) and its private one, base64url. */
export interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

/** The phone's subscription, as its browser made it: where to send, and its keys. */
export interface Subscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** A new VAPID key for a pair. */
export function newVapidKeys(): VapidKeys {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return { publicKey: ecdh.getPublicKey().toString("base64url"), privateKey: ecdh.getPrivateKey().toString("base64url") };
}

/** The push services a subscription may name: the browsers' own, never anywhere else. */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^([a-z0-9-]+\.)*push\.apple\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/];

/** Whether `endpoint` is a push service's address, over https: the only addresses a notification is sent to. */
export function isPushEndpoint(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    return url.protocol === "https:" && !url.port && !url.username && PUSH_HOSTS.some((host) => host.test(url.hostname));
  } catch {
    return false;
  }
}

const hmac = (key: Buffer, data: Buffer) => createHmac("sha256", key).update(data).digest();

/**
 * `payload` encrypted for the subscription's browser (RFC 8291, its aes128gcm content coding): one
 * record, its header carrying the salt and this message's own key. `salt` and `privateKey` are
 * given only by the tests.
 */
export function encrypt(payload: Buffer, subscription: Subscription, salt: Buffer = randomBytes(16), privateKey?: Buffer): Buffer {
  const browserKey = Buffer.from(subscription.keys.p256dh, "base64url");
  const auth = Buffer.from(subscription.keys.auth, "base64url");
  if (browserKey.length !== 65 || browserKey[0] !== 4 || auth.length !== 16) throw new Error("The subscription's keys aren't a browser's");
  const ecdh = createECDH("prime256v1");
  if (privateKey) ecdh.setPrivateKey(privateKey);
  else ecdh.generateKeys();
  const serverKey = ecdh.getPublicKey();
  const secret = ecdh.computeSecret(browserKey);
  const ikm = hmac(hmac(auth, secret), Buffer.concat([Buffer.from("WebPush: info\0"), browserKey, serverKey, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01")).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from("Content-Encoding: nonce\0\x01")).subarray(0, 12);
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  // The record's delimiter: its last (0x02), with no padding.
  const sealed = Buffer.concat([cipher.update(Buffer.concat([payload, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header.writeUInt8(serverKey.length, 20);
  return Buffer.concat([header, serverKey, sealed]);
}

/** The VAPID Authorization header for `endpoint` (RFC 8292): a JWT signed with the pair's key, for its push service, for 12 hours from `now`. */
export function vapidAuthorization(endpoint: string, keys: VapidKeys, subject: string, now = Date.now()): string {
  const point = Buffer.from(keys.publicKey, "base64url");
  const key = createPrivateKey({ key: { kty: "EC", crv: "P-256", d: keys.privateKey, x: point.subarray(1, 33).toString("base64url"), y: point.subarray(33, 65).toString("base64url") }, format: "jwk" });
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const input = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })}`;
  const signature = sign("sha256", Buffer.from(input), { key, dsaEncoding: "ieee-p1363" }).toString("base64url");
  return `vapid t=${input}.${signature}, k=${keys.publicKey}`;
}

/** How a notification went: sent, or the subscription gone (the phone unsubscribed, or its browser dropped it), which is then forgotten. */
export type PushOutcome = "sent" | "gone";

/**
 * Sends `message` (its JSON: what the service worker shows) to the subscription, signed with the
 * pair's VAPID key: kept by the push service up to a day for a phone that is off. Throws for a
 * subscription that isn't a push service's, and for a push service's refusal.
 */
export async function push(subscription: Subscription, message: Record<string, unknown>, keys: VapidKeys, subject: string, fetcher: typeof fetch = fetch): Promise<PushOutcome> {
  if (!isPushEndpoint(subscription.endpoint)) throw new Error("The subscription isn't a push service's");
  const body = encrypt(Buffer.from(JSON.stringify(message)), subscription);
  const answer = await fetcher(subscription.endpoint, {
    method: "POST",
    headers: { authorization: vapidAuthorization(subscription.endpoint, keys, subject), "content-encoding": "aes128gcm", "content-type": "application/octet-stream", ttl: "86400", urgency: "normal" },
    body: new Uint8Array(body),
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (answer.status === 404 || answer.status === 410) return "gone";
  if (!answer.ok) throw new Error(`The push service answered ${answer.status}`);
  return "sent";
}
