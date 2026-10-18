import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { json, type Response } from "./http.ts";
import { groupsIn, OWNER_GROUP } from "./roles.ts";

/** Who called a protected route, from the token API Gateway's authorizer checked, and from where. */
export interface Caller {
  /** The Cognito user id: the access token's subject. */
  userId: string;
  /** The app's X-Installation-Id, where it is a random UUID as the app makes them; null otherwise. */
  installationId: string | null;
  /** A hash of the network the request came from (networkOf), never the address itself. */
  network: string | null;
  /** The app's X-Machine-Key, an HMAC of the computer's machine id made on it (computers.ts), where it has a machine key's shape; null otherwise. */
  machineKey: string | null;
  /**
   * The Cognito device the sign-in is on: the access token's device_key, which Cognito sets for the
   * device the app proved itself as (every device is remembered, so every sign-in has one); null in
   * a token without one.
   */
  deviceKey: string | null;
  /** The user's name in the user pool (its id, as email is an alias), which Cognito's admin calls take. */
  username: string;
  /**
   * Whether the account is the owner's (roles.ts): its access token names OWNER_GROUP in
   * `cognito:groups`, which only the administrator's script can put it in. Never anything the app sends.
   */
  owner: boolean;
  /** When the access token was issued (its `iat`), in seconds since the epoch; null in a token without one. */
  issuedAt: number | null;
  /**
   * When the sign-in the token is of proved the password (its `auth_time`), in seconds since the
   * epoch: a refresh keeps it, so it is when the password (or the authenticator's code) was last
   * typed, never just when the token was made. Null in a token without one.
   */
  authTime: number | null;
}

/** A machine key as the app makes them: an HMAC-SHA256, base64url (computers.ts). */
export const MACHINE_KEY = /^[A-Za-z0-9_-]{43}$/;

/** A Cognito device key: the user pool's region, an underscore and a UUID. */
const DEVICE_KEY = /^[a-z]{2}(-[a-z]+)+-\d+_[0-9a-f-]{36}$/;

/** A Cognito user id: a UUID, as the owner's routes take one in their path. */
export const USER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A random (version 4) UUID, as the app's installation ids are. */
export const INSTALLATION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/**
 * The caller of a route behind the API's Cognito JWT authorizer, which has already checked the
 * token's signature, issuer, expiry and app client before this runs; or the 401 that turns away an
 * ID token (it is for the app itself, not the API) or a token without a subject.
 */
export function callerOf(event: APIGatewayProxyEventV2WithJWTAuthorizer): Caller | Response {
  const claims = event.requestContext.authorizer?.jwt?.claims ?? {};
  if (claims.token_use !== "access" || typeof claims.sub !== "string" || !claims.sub) return json(401, { error: "access_token_required" });
  const installation = event.headers?.["x-installation-id"]?.toLowerCase();
  const machineKey = event.headers?.["x-machine-key"];
  return {
    userId: claims.sub,
    installationId: installation && INSTALLATION_ID.test(installation) ? installation : null,
    network: networkOf(event.requestContext.http?.sourceIp),
    machineKey: machineKey && MACHINE_KEY.test(machineKey) ? machineKey : null,
    deviceKey: typeof claims.device_key === "string" && DEVICE_KEY.test(claims.device_key) ? claims.device_key : null,
    username: typeof claims.username === "string" && claims.username ? claims.username : claims.sub,
    owner: groupsIn(claims["cognito:groups"]).includes(OWNER_GROUP),
    issuedAt: secondsOf(claims.iat),
    authTime: secondsOf(claims.auth_time),
  };
}

/** A time claim, in seconds since the epoch: API Gateway hands a number claim to the function as a string. Null for anything else. */
function secondsOf(claim: unknown): number | null {
  return Number.isSafeInteger(Number(claim)) && Number(claim) > 0 ? Number(claim) : null;
}

/**
 * 401 signed_out where `caller`'s token is from a sign-in the account's last password reset ended
 * (AccountItem.signedOutAt, postConfirmation.ts): issued before it. Cognito's own global sign-out
 * revoked the refresh tokens, but an access token stays valid to API Gateway's authorizer until it
 * expires, so the backend refuses it itself, and the app signs out at once. And 401 account_deleted
 * for every token of an account its owner deleted (AccountItem.deletedAt, accountData.ts), however
 * new: its user is gone from the user pool, or going. Null otherwise.
 */
export function signedOutRefusal(account: { signedOutAt?: string; deletedAt?: string } | null | undefined, caller: Pick<Caller, "issuedAt">): Response | null {
  if (account?.deletedAt) return json(401, { error: "account_deleted", message: "This OneProfile account was deleted" });
  const at = account?.signedOutAt ? Date.parse(account.signedOutAt) : Number.NaN;
  if (Number.isNaN(at) || caller.issuedAt === null || caller.issuedAt * 1000 >= at) return null;
  return json(401, { error: "signed_out", message: "The account's password was reset, which signed out every computer: sign in again" });
}

/** A route's work for a signed-in caller: the caller, or callerOf's 401. */
export function signedIn<E extends APIGatewayProxyEventV2WithJWTAuthorizer>(work: (request: { event: E; caller: Caller }) => Response | Promise<Response>) {
  return (event: E): Response | Promise<Response> => {
    const caller = callerOf(event);
    return "statusCode" in caller ? caller : work({ event, caller });
  };
}

/**
 * The network an address is in (its /24, or an IPv6 address's /48), hashed: enough to tell that two
 * requests came from the same place, or didn't, without keeping where that is. Null for anything
 * that isn't an IP address.
 */
export function networkOf(address: string | undefined): string | null {
  if (!address) return null;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  const ip = mapped ?? address;
  let prefix: string;
  if (isIP(ip) === 4) {
    prefix = `v4:${ip.split(".").slice(0, 3).join(".")}`;
  } else if (isIP(ip) === 6) {
    const [head = "", tail = ""] = ip.toLowerCase().split("::");
    const left = head ? head.split(":") : [];
    const right = ip.includes("::") && tail ? tail.split(":") : [];
    const groups = ip.includes("::") ? [...left, ...Array<string>(8 - left.length - right.length).fill("0"), ...right] : left;
    prefix = `v6:${groups.slice(0, 3).map((group) => group.padStart(4, "0")).join(":")}`;
  } else {
    return null;
  }
  return createHash("sha256").update(prefix).digest("base64url").slice(0, 22);
}
