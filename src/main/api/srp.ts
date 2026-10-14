import { createHash, createHmac, randomBytes } from "node:crypto";

/**
 * SRP-6a as Cognito's user pools do it (docs/aws-architecture.md, "Signing in"): the password is
 * never sent, only a proof that it is known, which Cognito checks against the verifier it keeps. The
 * same protocol signs a remembered device in with its own random secret. This follows AWS's own
 * client (amazon-cognito-identity-js's AuthenticationHelper), and test/srp.test.ts holds vectors
 * from it: the 3072-bit group of RFC 3526, g = 2, SHA-256, numbers hashed in their signed
 * (two's-complement) hex form, and HKDF's "Caldera Derived Key" for the 16-byte key.
 */

/** RFC 3526's 3072-bit MODP group's prime. */
export const N = BigInt(
  "0xFFFFFFFFFFFFFFFFC90FDAA22168C234C4C6628B80DC1CD129024E088A67CC74020BBEA63B139B22514A08798E3404DDEF9519B3CD3A431B302B0A6DF25F14374FE1356D6D51C245E485B576625E7EC6F44C42E9A637ED6B0BFF5CB6F406B7EDEE386BFB5A899FA5AE9F24117C4B1FE649286651ECE45B3DC2007CB8A163BF0598DA48361C55D39A69163FA8FD24CF5F83655D23DCA3AD961C62F356208552BB9ED529077096966D670C354E4ABC9804F1746C08CA18217C32905E462E36CE3BE39E772C180E86039B2783A2EC07A28FB5C55DF06F4C52C9DE2BCBF6955817183995497CEA956AE515D2261898FA051015728E5A8AAAC42DAD33170D04507A33A85521ABDF1CBA64ECFB850458DBEF0A8AEA71575D060C7DB3970F85A6E1E4C7ABF5AE8CDB0933D71E8C94E04A25619DCEE3D2261AD2EE6BF12FFA06D98A0864D87602733EC86A64521F2B18177B200CBBE117577A615D6C770988C0BAD946E208E24FA074E5AB3143DB5BFCE0FD108E4B82D120A93AD2CAFFFFFFFFFFFFFFFF",
);
export const g = 2n;

/** A non-negative number as even-length hex, with a 00 before a first byte of 0x80 or more, as Java's BigInteger.toByteArray() writes it. */
export function padHex(n: bigint): string {
  if (n < 0n) throw new Error("SRP's numbers are never negative");
  let hex = n.toString(16);
  if (hex.length % 2) hex = `0${hex}`;
  return /^[89a-f]/.test(hex) ? `00${hex}` : hex;
}

const sha256 = (data: string | Buffer): string => createHash("sha256").update(data).digest("hex");
/** SHA-256 of the bytes hex `hex` holds, as hex. */
export const hexHash = (hex: string): string => sha256(Buffer.from(hex, "hex"));
export const fromHex = (hex: string): bigint => BigInt(`0x${hex}`);

/** x mod N, never negative. */
export const mod = (x: bigint): bigint => ((x % N) + N) % N;

/** base^exponent mod N, by squaring. */
export function modPow(base: bigint, exponent: bigint): bigint {
  let result = 1n;
  let b = mod(base);
  for (let e = exponent; e > 0n; e >>= 1n) {
    if (e & 1n) result = (result * b) % N;
    b = (b * b) % N;
  }
  return result;
}

/** k = H(N | g), SRP-6a's multiplier. */
export const k = fromHex(hexHash(`${padHex(N)}${padHex(g)}`));

/** x = H(salt | H(<pool> <user>:<password>)): the password, as the verifier was made from it. */
export function passwordHash(pool: string, user: string, password: string, saltHex: string): bigint {
  return fromHex(hexHash(`${padHex(fromHex(saltHex))}${sha256(`${pool}${user}:${password}`)}`));
}

/** u = H(A | B), the scrambler both sides compute. */
export function scrambler(A: bigint, B: bigint): bigint {
  return fromHex(hexHash(`${padHex(A)}${padHex(B)}`));
}

/** The 16-byte key from the shared S: HKDF with u as its salt, its info "Caldera Derived Key", one block. */
export function derivedKey(S: bigint, u: bigint): Buffer {
  const prk = createHmac("sha256", Buffer.from(padHex(u), "hex")).update(Buffer.from(padHex(S), "hex")).digest();
  return createHmac("sha256", prk).update(Buffer.concat([Buffer.from("Caldera Derived Key", "utf8"), Buffer.from([1])])).digest().subarray(0, 16);
}

/** PASSWORD_CLAIM_SIGNATURE: the key's HMAC of the pool, the user, Cognito's SECRET_BLOCK and the time sent with it. */
export function claimSignature(key: Buffer, pool: string, user: string, secretBlock: string, timestamp: string): string {
  const message = Buffer.concat([Buffer.from(pool, "utf8"), Buffer.from(user, "utf8"), Buffer.from(secretBlock, "base64"), Buffer.from(timestamp, "utf8")]);
  return createHmac("sha256", key).update(message).digest("base64");
}

/**
 * One SRP sign-in's client side: its random secret a, and the public A = g^a sent to Cognito
 * (SRP_A). `pool` is the user pool's name (its id after the region's "_"), or for a device, its
 * group key.
 */
export class SrpSession {
  readonly A: bigint;

  constructor(
    readonly pool: string,
    /** The secret a, 128 random bytes: given only by the tests. */
    private readonly a: bigint = fromHex(randomBytes(128).toString("hex")),
  ) {
    this.A = modPow(g, a);
    if (this.A === 0n) throw new Error("SRP's A came out 0");
  }

  /** SRP_A, as InitiateAuth and DEVICE_SRP_AUTH take it. */
  get srpA(): string {
    return this.A.toString(16);
  }

  /**
   * The 16-byte key both sides derive, from Cognito's answer (its B and the account's salt, hex)
   * and the password of `user` (USER_ID_FOR_SRP, or a device's key). The password is used here
   * and kept nowhere.
   */
  key(user: string, password: string, srpB: string, saltHex: string): Buffer {
    const B = fromHex(srpB);
    if (mod(B) === 0n) throw new Error("Cognito's SRP_B is 0 mod N: refusing it");
    const u = scrambler(this.A, B);
    if (u === 0n) throw new Error("SRP's u came out 0");
    const x = passwordHash(this.pool, user, password, saltHex);
    return derivedKey(modPow(B - k * modPow(g, x), this.a + u * x), u);
  }

  /** The claim's PASSWORD_CLAIM_SIGNATURE, for `user`, over Cognito's SECRET_BLOCK and the TIMESTAMP sent with it. */
  signature(key: Buffer, user: string, secretBlock: string, timestamp: string): string {
    return claimSignature(key, this.pool, user, secretBlock, timestamp);
  }
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The TIMESTAMP Cognito takes with a claim, in UTC: "Tue Oct 6 09:05:03 UTC 2026", its day not padded. */
export function cognitoTimestamp(date: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${DAYS[date.getUTCDay()]} ${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()} ${two(date.getUTCHours())}:${two(date.getUTCMinutes())}:${two(date.getUTCSeconds())} UTC ${date.getUTCFullYear()}`;
}

/** A device's own secret, made when Cognito first remembers it: its random password, and what ConfirmDevice is sent. */
export interface DeviceSecret {
  /** The random password the device signs in with (DEVICE_SRP_AUTH): kept, encrypted, as the refresh token is. */
  password: string;
  /** ConfirmDevice's DeviceSecretVerifierConfig: the salt and verifier Cognito checks the device against. */
  verifierConfig: { Salt: string; PasswordVerifier: string };
}

/**
 * A new device's secret: a random password, and its verifier g^x for `groupKey` and `deviceKey`
 * (NewDeviceMetadata's DeviceGroupKey and DeviceKey). `password` and `saltHex` are given only by the tests.
 */
export function deviceSecret(groupKey: string, deviceKey: string, password = randomBytes(40).toString("base64"), saltHex = padHex(fromHex(randomBytes(16).toString("hex")))): DeviceSecret {
  const verifier = padHex(modPow(g, passwordHash(groupKey, deviceKey, password, saltHex)));
  return { password, verifierConfig: { Salt: Buffer.from(saltHex, "hex").toString("base64"), PasswordVerifier: Buffer.from(verifier, "hex").toString("base64") } };
}
