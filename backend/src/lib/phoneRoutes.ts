import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { accountRefusal } from "./accountCheck.ts";
import type { AccountRecord, Accounts } from "./accounts.ts";
import { type Caller, signedIn, signedOutRefusal } from "./caller.ts";
import { json, type Response } from "./http.ts";
import { log as defaultLog, type Log } from "./log.ts";
import { type Limit, type PairItem, type Phones, phonesFromEnvironment, type PhoneRecord, retryAt, withinLimit } from "./phones.ts";
import { type Relay, relayFromEnvironment, relayUrl } from "./relay.ts";

/** What the phone companion's routes are given: the clock, the table's phone items, the relay and the log. Tests give their own. */
export interface PhoneRouteOptions {
  now?: () => Date;
  phones?: () => Phones;
  relay?: () => Relay;
  /** The relay's address (wss://...), which a ticket connects to. */
  relayUrl?: () => string;
  log?: Log;
}

/** `options` with the infrastructure's for what it doesn't give, each made only when first used. */
export function phoneDeps(options: PhoneRouteOptions) {
  return {
    now: options.now ?? (() => new Date()),
    phones: options.phones ?? (() => phonesFromEnvironment()),
    relay: options.relay ?? (() => relayFromEnvironment()),
    relayUrl: options.relayUrl ?? (() => relayUrl()),
    log: options.log ?? defaultLog,
  } satisfies Required<PhoneRouteOptions>;
}

/** 429 rate_limited for `limit`'s window, with when the next one starts. */
export function limited(limit: Limit, now: Date): Response {
  return json(429, { error: "rate_limited", retryAt: retryAt(limit, now), message: "Too many requests: try again in a little while" });
}

/** Counts the request against `limit` for `scope`: the 429 that refuses it once the window's are used, or null. */
export async function overLimit(phones: Phones, userId: string, scope: string, limit: Limit, now: Date): Promise<Response | null> {
  return (await withinLimit(phones, userId, scope, limit, now)) ? null : limited(limit, now);
}

/**
 * A phone app's route (docs/api-contract.md, "The phone app's routes"): `work`, for a caller signed
 * in with the phone app's client (API Gateway's PhoneJwt authorizer checked the token), whose
 * account is still there and passes the account's checks (accountRefusal: its terms, not disabled,
 * a trial or plan), and whose sign-in has a Cognito device (every sign-in does: the user pool
 * remembers each device), which its pair is bound to. A phone is never one of the account's
 * computers: it takes no device and no session, and needs neither. `pair` is the phone's pair, the
 * one bound to its sign-in's device, or null.
 */
export function checkedPhone<E extends APIGatewayProxyEventV2WithJWTAuthorizer>(
  accounts: () => Accounts,
  phones: () => Phones,
  work: (request: { event: E; caller: Caller & { deviceKey: string }; record: AccountRecord; phone: PhoneRecord; pair: PairItem | null; now: Date }) => Response | Promise<Response>,
  now: () => Date,
) {
  return signedIn<E>(async ({ event, caller }) => {
    const record = await accounts().record(caller.userId);
    const at = now();
    const refusal = signedOutRefusal(record.account, caller) ?? accountRefusal({ ...record, owner: caller.owner }, at);
    if (refusal) return refusal;
    if (!caller.deviceKey) return json(403, { error: "phone_device_required", message: "This phone's sign-in has no device: sign out and in again" });
    const phone = await phones().record(caller.userId, at);
    const pair = phone.pairs.find((p) => p.phoneDeviceKey === caller.deviceKey) ?? null;
    return work({ event, caller: caller as Caller & { deviceKey: string }, record, phone, pair, now: at });
  });
}

/** What a phone says of itself as it pairs: what kind of phone (its label, "iPhone") and its platform ("ios", "android", "other"), plain and short. */
export function phoneDetails(body: Record<string, unknown> | undefined): { label: string; platform: string } | null {
  const { label, platform } = body ?? {};
  if (typeof platform !== "string" || !/^[a-z]{1,16}$/.test(platform)) return null;
  if (typeof label !== "string") return null;
  const name = label.replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trim().slice(0, 40);
  return name ? { label: name, platform } : null;
}

/** A pair's id as a route's path names it, or null for one that can't be one. */
export function pairIdParameter(value: string | undefined): string | null {
  return value && /^[A-Za-z0-9_-]{22}$/.test(value) ? value : null;
}
