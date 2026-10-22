import type { AccountItem, AccountRecord, DeviceItem } from "./accounts.ts";
import type { Caller } from "./caller.ts";
import { json, timestamp, type Response } from "./http.ts";

/**
 * The account's devices (docs/aws-architecture.md, "Licensing and sharing", measures 1, 2 and 5):
 * which installation a request comes from, how it stands with the account, and the removals
 * ("swaps") a plan allows in 30 days. Pure: the same items and time always give the same answer;
 * the handlers write what these decide.
 *
 * An installation is bound to the Cognito device of the sign-in that registered it (the access
 * token's device_key, which Cognito sets and the API's authorizer checks): a copy of its
 * installation id on another computer, signed in there, is that computer's own new sign-in, which
 * must register it again, taking it from the first. So one of the plan's devices is one computer.
 */

/** The window the plan's swaps are counted in. */
export const SWAP_DAYS = 30;

const DAY_MS = 86_400_000;

/**
 * Where the asking installation stands with the account, for this sign-in: not registered by it
 * (not one of the account's devices; a removed one signed in anew; or one another sign-in
 * registered, or that waited on a code before codes were dropped, which this sign-in may take by
 * registering), in use, or removed (its own sign-in: it is signed out).
 */
export type DeviceStanding = "UNREGISTERED" | "ACTIVE" | "REMOVED";

/** The asking installation's device, if the account has it. */
export function deviceOf(record: Pick<AccountRecord, "devices">, installationId: string | null): DeviceItem | undefined {
  return installationId ? record.devices.find((device) => device.installationId === installationId) : undefined;
}

/**
 * How `caller`'s installation stands with the account (DeviceStanding), or null when it sent no
 * installation id. A device keeps the Cognito device of the sign-in that last registered it. A
 * removed device is REMOVED to that sign-in, and to one with no device key; another sign-in there
 * is UNREGISTERED, as it may register again.
 */
export function standingOf(record: Pick<AccountRecord, "devices">, caller: Pick<Caller, "installationId" | "deviceKey">): DeviceStanding | null {
  if (!caller.installationId) return null;
  const device = deviceOf(record, caller.installationId);
  if (!device) return "UNREGISTERED";
  if (device.status === "REMOVED") return caller.deviceKey && caller.deviceKey !== device.cognitoDeviceKey ? "UNREGISTERED" : "REMOVED";
  return device.status === "ACTIVE" && caller.deviceKey && caller.deviceKey === device.cognitoDeviceKey ? "ACTIVE" : "UNREGISTERED";
}

/**
 * Why `caller` may not use a route that needs an active device (docs/api-contract.md, "active
 * device"), as the answer that says so, or null when it may: 403 device_removed or
 * device_unregistered (no installation id sent counts as one).
 */
export function deviceRefusal(record: Pick<AccountRecord, "devices">, caller: Pick<Caller, "installationId" | "deviceKey">): Response | null {
  const standing = standingOf(record, caller) ?? "UNREGISTERED";
  if (standing === "ACTIVE") return null;
  if (standing === "REMOVED") return removed();
  return json(403, { error: "device_unregistered", message: "This sign-in hasn't registered this computer as one of the account's devices: register it" });
}

/** 403 device_removed: the device was removed from the account, and its sign-in is over. */
export function removed(): Response {
  return json(403, { error: "device_removed", message: "This computer was removed from the account: sign in again to use it" });
}

/**
 * The computer (DeviceItem.computer, a TRIALCOMPUTER# key) `device` is on, where known: the one it
 * last registered from, or, for a device from before they were kept, the one the trial started on,
 * where it started on that installation; `here`'s for the asking installation, from its request.
 */
export function computerOf(record: Pick<AccountRecord, "trial">, device: DeviceItem, here?: { installationId: string; computer: string | null }): string | undefined {
  if (here?.computer && device.installationId === here.installationId) return here.computer;
  if (device.computer) return device.computer;
  return record.trial?.computer && record.trial.installationId === device.installationId ? record.trial.computer : undefined;
}

/** The account's ACTIVE devices on `computer`, other than the installation `except`. */
export function activeOn(record: Pick<AccountRecord, "devices" | "trial">, computer: string | null, except: string): DeviceItem[] {
  if (!computer) return [];
  return record.devices.filter((device) => device.status === "ACTIVE" && device.installationId !== except && computerOf(record, device) === computer);
}

/**
 * The account's ACTIVE devices that are on the same computer as another of them (computerOf, with
 * the asking installation's from `here`): of each computer's, all but the one kept, which is the
 * asking installation where it is one of them, and otherwise the one seen last. Each to remove,
 * with the one kept instead. Devices whose computer isn't known are never among them.
 */
export function duplicatesOf(record: Pick<AccountRecord, "devices" | "trial">, here: { installationId: string; computer: string | null }): Array<{ device: DeviceItem; keptBy: string }> {
  const byComputer = new Map<string, DeviceItem[]>();
  for (const device of record.devices) {
    const computer = device.status === "ACTIVE" ? computerOf(record, device, here) : undefined;
    if (computer) byComputer.set(computer, [...(byComputer.get(computer) ?? []), device]);
  }
  const seen = (device: DeviceItem) => device.lastSeenAt ?? device.registeredAt ?? "";
  return [...byComputer.values()].flatMap((devices) => {
    if (devices.length < 2) return [];
    const kept =
      devices.find((device) => device.installationId === here.installationId) ??
      devices.reduce((last, device) => (seen(device) > seen(last) || (seen(device) === seen(last) && device.installationId > last.installationId) ? device : last));
    return devices.filter((device) => device !== kept).map((device) => ({ device, keptBy: kept.installationId }));
  });
}

/** The account's removals of the last SWAP_DAYS days, oldest first: anything older, or not a time, falls away. */
export function recentSwaps(account: Pick<AccountItem, "recentSwaps"> | null, now: Date): string[] {
  return recentOf(account?.recentSwaps, now);
}

/** The times of `times` (an account's list of them: its removals, person swaps or corrections) in the last SWAP_DAYS days, oldest first. */
export function recentOf(times: unknown, now: Date): string[] {
  return within(times, now, SWAP_DAYS * DAY_MS);
}

function within(times: unknown, now: Date, spanMs: number): string[] {
  const at = now.getTime();
  return (Array.isArray(times) ? times : [])
    .filter((time): time is string => typeof time === "string" && Date.parse(time) > at - spanMs && Date.parse(time) <= at)
    .sort((a, b) => Date.parse(a) - Date.parse(b));
}

/** The removals left now, of the plan's `allowed` in SWAP_DAYS days, and when the next one frees up when none is left; with no limit (null, the owner's), null and null. */
export function swapsLeft(account: Pick<AccountItem, "recentSwaps"> | null, allowed: number | null, now: Date): { left: number | null; nextSwapAt: string | null } {
  return leftOf(account?.recentSwaps, allowed, now);
}

/** Of `allowed` in SWAP_DAYS days, those `times` leave now, and when the next frees up when none is left; with no limit (null), null and null. */
export function leftOf(times: unknown, allowed: number | null, now: Date): { left: number | null; nextSwapAt: string | null } {
  if (allowed === null) return { left: null, nextSwapAt: null };
  const used = recentOf(times, now);
  const left = Math.max(0, allowed - used.length);
  // The oldest removal that keeps the count at the limit leaves the window first.
  const freeing = used[used.length - allowed];
  return { left, nextSwapAt: left > 0 || freeing === undefined ? null : timestamp(new Date(Date.parse(freeing) + SWAP_DAYS * DAY_MS)) };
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
