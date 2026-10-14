import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import type { AccountItem, AccountRecord, CodeItem, CodeKind, DeviceItem } from "./accounts.ts";
import type { Caller } from "./caller.ts";
import { json, timestamp, type Response } from "./http.ts";

/**
 * The account's devices (docs/aws-architecture.md, "Licensing and sharing", measures 1, 2, 4 and
 * 5): which installation a request comes from, how it stands with the account, the code emailed
 * to each new one, and the removals ("swaps") a plan allows in 30 days. Pure: the same items and
 * time always give the same answer; the handlers write what these decide.
 *
 * An installation is bound to the Cognito device its code was entered on (the access token's
 * device_key, which Cognito sets and the API's authorizer checks): a copy of its installation id
 * on another computer, signed in there, is that computer's own new sign-in, and must enter a code
 * of its own, which replaces the first. So one of the plan's devices is one computer.
 */

/** How long an emailed code is accepted. */
export const CODE_MINUTES = 10;
/** Wrong codes allowed against one: then a new one must be sent. */
export const CODE_ATTEMPTS = 5;
/** How soon an installation may be sent another code. */
export const RESEND_SECONDS = 60;
/** How many codes an account may be emailed in a day, whichever installations ask: a bound on what a script could send. */
export const CODES_PER_DAY = 10;
/** The window the plan's swaps are counted in. */
export const SWAP_DAYS = 30;

const DAY_MS = 86_400_000;

/**
 * Where the asking installation stands with the account, for this sign-in: not one of its devices
 * (or a removed one signed in anew, which may register again), waiting on its emailed code
 * (a new device, or an active one from a sign-in on another Cognito device), in use, or removed
 * (its own sign-in: it is signed out).
 */
export type DeviceStanding = "UNREGISTERED" | "PENDING" | "ACTIVE" | "REMOVED";

/** The asking installation's device, if the account has it. */
export function deviceOf(record: Pick<AccountRecord, "devices">, installationId: string | null): DeviceItem | undefined {
  return installationId ? record.devices.find((device) => device.installationId === installationId) : undefined;
}

/**
 * How `caller`'s installation stands with the account (DeviceStanding), or null when it sent no
 * installation id. A device keeps the Cognito device of the sign-in that registered it, and once
 * its code is entered, of the one that entered it. A removed device is REMOVED to that sign-in, and
 * to one with no device key; another sign-in there is UNREGISTERED, as it may register again.
 */
export function standingOf(record: Pick<AccountRecord, "devices">, caller: Pick<Caller, "installationId" | "deviceKey">): DeviceStanding | null {
  if (!caller.installationId) return null;
  const device = deviceOf(record, caller.installationId);
  if (!device) return "UNREGISTERED";
  if (device.status === "REMOVED") return caller.deviceKey && caller.deviceKey !== device.cognitoDeviceKey ? "UNREGISTERED" : "REMOVED";
  if (device.status === "ACTIVE") return caller.deviceKey && caller.deviceKey === device.cognitoDeviceKey ? "ACTIVE" : "PENDING";
  return "PENDING";
}

/**
 * Why `caller` may not use a route that needs an active device (docs/api-contract.md, "active
 * device"), as the answer that says so, or null when it may: 403 device_removed, device_pending or
 * device_unregistered (no installation id sent counts as one).
 */
export function deviceRefusal(record: Pick<AccountRecord, "devices">, caller: Pick<Caller, "installationId" | "deviceKey">): Response | null {
  const standing = standingOf(record, caller) ?? "UNREGISTERED";
  if (standing === "ACTIVE") return null;
  if (standing === "REMOVED") return removed();
  if (standing === "PENDING") return json(403, { error: "device_pending", message: "Enter the code emailed to the account to use this computer" });
  return json(403, { error: "device_unregistered", message: "This computer isn't one of the account's devices: register it" });
}

/** 403 device_removed: the device was removed from the account, and its sign-in is over. */
export function removed(): Response {
  return json(403, { error: "device_removed", message: "This computer was removed from the account: sign in again to use it" });
}

/** The account's removals of the last SWAP_DAYS days, oldest first: anything older, or not a time, falls away. */
export function recentSwaps(account: Pick<AccountItem, "recentSwaps"> | null, now: Date): string[] {
  return within(account?.recentSwaps, now, SWAP_DAYS * DAY_MS);
}

/** The codes the account was emailed in the last day, oldest first. */
export function recentCodes(account: Pick<AccountItem, "recentCodes"> | null, now: Date): string[] {
  return within(account?.recentCodes, now, DAY_MS);
}

function within(times: unknown, now: Date, spanMs: number): string[] {
  const at = now.getTime();
  return (Array.isArray(times) ? times : [])
    .filter((time): time is string => typeof time === "string" && Date.parse(time) > at - spanMs && Date.parse(time) <= at)
    .sort((a, b) => Date.parse(a) - Date.parse(b));
}

/** The removals left now, of the plan's `allowed` in SWAP_DAYS days, and when the next one frees up when none is left; with no limit (null, the owner's), null and null. */
export function swapsLeft(account: Pick<AccountItem, "recentSwaps"> | null, allowed: number | null, now: Date): { left: number | null; nextSwapAt: string | null } {
  if (allowed === null) return { left: null, nextSwapAt: null };
  const used = recentSwaps(account, now);
  const left = Math.max(0, allowed - used.length);
  // The oldest removal that keeps the count at the limit leaves the window first.
  const freeing = used[used.length - allowed];
  return { left, nextSwapAt: left > 0 || freeing === undefined ? null : timestamp(new Date(Date.parse(freeing) + SWAP_DAYS * DAY_MS)) };
}

/** A new 6-digit code, from the operating system's random source. */
export function newCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

/**
 * What is kept of `code`: the backend's HMAC of it with its secret, for this account, installation
 * and purpose alone (a new device's code, or a takeover's, which can't stand in for each other). A
 * code is 6 digits, so a plain hash could be reversed from the table by trying each; without the
 * secret, the table says nothing of it.
 */
export function codeHash(secret: string, userId: string, installationId: string, code: string, kind: CodeKind = "device"): string {
  return createHmac("sha256", secret).update(`${kind === "takeover" ? "session" : "device"}-code:${userId}:${installationId}:${code}`).digest("base64url");
}

/** Whether `code` is the one `item` keeps, of `kind`, compared in constant time. */
export function codeMatches(secret: string, userId: string, item: CodeItem, code: string, kind: CodeKind = "device"): boolean {
  const given = Buffer.from(codeHash(secret, userId, item.installationId, code, kind));
  const kept = Buffer.from(item.codeHash);
  return given.length === kept.length && timingSafeEqual(given, kept);
}

/** Whether `item` still takes codes at `now`: not past its end, nor its wrong attempts. */
export function codeState(item: CodeItem | undefined, now: Date): "none" | "expired" | "exhausted" | "open" {
  if (!item) return "none";
  if (!(typeof item.expiresAt === "number" && now.getTime() < item.expiresAt * 1000)) return "expired";
  if (!(typeof item.attempts === "number" && item.attempts < CODE_ATTEMPTS)) return "exhausted";
  return "open";
}

/** A new code's item, of `kind`: its hash, no attempts, and its end CODE_MINUTES from now (also its time to live). */
export function codeItem(secret: string, userId: string, installationId: string, code: string, sentTo: string, now: Date, kind: CodeKind = "device"): CodeItem {
  return { installationId, codeHash: codeHash(secret, userId, installationId, code, kind), attempts: 0, sentAt: timestamp(now), sentTo, expiresAt: Math.floor(now.getTime() / 1000) + CODE_MINUTES * 60 };
}

/**
 * When another code may be sent for `installationId`, or null for now: RESEND_SECONDS after its
 * last, a new device's or a takeover's, and while the account has had fewer than CODES_PER_DAY in a
 * day, of either.
 */
export function nextCodeAt(record: Pick<AccountRecord, "account" | "codes"> & Partial<Pick<AccountRecord, "takeovers">>, installationId: string, now: Date): string | null {
  const sentAts = [...record.codes, ...(record.takeovers ?? [])].filter((code) => code.installationId === installationId).map((code) => Date.parse(code.sentAt ?? "")).filter(Number.isFinite);
  const lastAt = sentAts.length ? Math.max(...sentAts) : Number.NaN;
  const perInstallation = Number.isFinite(lastAt) && now.getTime() < lastAt + RESEND_SECONDS * 1000 ? lastAt + RESEND_SECONDS * 1000 : 0;
  const sent = recentCodes(record.account, now);
  const perAccount = sent.length >= CODES_PER_DAY ? Date.parse(sent[sent.length - CODES_PER_DAY] ?? "") + DAY_MS : 0;
  const at = Math.max(perInstallation, perAccount);
  return at > now.getTime() ? timestamp(new Date(at)) : null;
}

/** An email as the answers show where a code went: its first character, then the domain (s•••@example.com). */
export function maskedEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 1) return "•••";
  return `${email[0]}•••${email.slice(at)}`;
}

/** What the app says of itself when it registers, checked: `platform` and `appVersion` short and plain, `label` the computer's name, without control characters. */
export function deviceDetails(body: Record<string, unknown> | undefined): { platform: string; appVersion: string; label?: string } | null {
  const platform = body?.platform;
  const appVersion = body?.appVersion;
  const label = body?.label;
  if (typeof platform !== "string" || !/^[a-z0-9]{1,16}$/.test(platform)) return null;
  if (typeof appVersion !== "string" || !/^[0-9A-Za-z.+-]{1,32}$/.test(appVersion)) return null;
  if (label !== undefined && typeof label !== "string") return null;
  const name = typeof label === "string" ? label.replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trim().slice(0, 64) : "";
  return { platform, appVersion, ...(name ? { label: name } : {}) };
}

/** A device as the API answers it (docs/api-contract.md, GET /devices). */
export function deviceView(device: DeviceItem, current?: boolean) {
  return {
    installationId: device.installationId,
    status: device.status,
    ...(device.label ? { label: device.label } : {}),
    ...(device.platform ? { platform: device.platform } : {}),
    ...(device.appVersion ? { appVersion: device.appVersion } : {}),
    ...(device.registeredAt ? { registeredAt: device.registeredAt } : {}),
    ...(device.verifiedAt ? { verifiedAt: device.verifiedAt } : {}),
    ...(device.lastSeenAt ? { lastSeenAt: device.lastSeenAt } : {}),
    ...(device.removedAt ? { removedAt: device.removedAt } : {}),
    ...(current === undefined ? {} : { current }),
  };
}

/** A platform's name, for an email: one the code knows, never what the app sent. */
export function platformName(platform: string | undefined): string {
  return platform === "darwin" ? "macOS" : platform === "win32" ? "Windows" : platform === "linux" ? "Linux" : "a computer";
}
