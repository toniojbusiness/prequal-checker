import type { AccountRecord, Accounts, DeviceItem } from "./accounts.ts";
import { fingerprintSecret } from "./computers.ts";
import { log as defaultLog, type Log } from "./log.ts";
import { cutOffComputer } from "./phoneRoutes.ts";
import type { Phones } from "./phones.ts";
import type { Relay } from "./relay.ts";
import { type Users, usersFromEnvironment } from "./users.ts";

/** What the device, session and profile routes are given: the clock, the backend's secret, the user pool and the log. Tests give their own. */
export interface DeviceRouteOptions {
  /** The server's clock. */
  now?: () => Date;
  /** The fingerprint secret (computers.ts), which profiles are keyed with. */
  secret?: () => Promise<string>;
  users?: Pick<Users, "forgetDevice">;
  log?: Log;
}

/** `options` with the infrastructure's for what it doesn't give, each made only when first used. */
export function deviceDeps(options: DeviceRouteOptions) {
  return {
    now: options.now ?? (() => new Date()),
    secret: options.secret ?? (() => fingerprintSecret()),
    users: options.users ?? { forgetDevice: (username, key) => usersFromEnvironment().forgetDevice(username, key) },
    log: options.log ?? defaultLog,
  } satisfies Required<DeviceRouteOptions>;
}

/**
 * Forgets the Cognito device `deviceKey`, which ends the sign-in bound to it: its refresh token is
 * refused. A failure is logged, not answered: every protected route refuses that sign-in anyway
 * (403 device_removed, or device_unregistered on a device another sign-in took).
 */
export async function forget(users: Pick<Users, "forgetDevice">, username: string, deviceKey: string, log: Log): Promise<void> {
  try {
    await users.forgetDevice(username, deviceKey);
  } catch (err) {
    log.error("cognito device not forgotten", { error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) });
  }
}

/**
 * What follows a device's removal, once it is written: Cognito forgets its device, so its refresh
 * token is refused; the session, if it held it, is free for another computer at once (conditional on
 * its holding it still: it could renew it no more); and it is cut off from its paired phones
 * (cutOffComputer): its pairs undone, each phone told, and its connections to the phone relay
 * closed. None of it fails the removal: the computer's routes refuse it already, and API Gateway
 * closes a connection within 2 hours.
 */
export async function signOff(
  deps: { table: Accounts; users: Pick<Users, "forgetDevice">; phones: () => Phones; relay: () => Relay; log: Log; now: Date },
  username: string,
  userId: string,
  record: Pick<AccountRecord, "lease">,
  device: DeviceItem,
): Promise<void> {
  const { table, users, phones, relay, log, now } = deps;
  if (device.cognitoDeviceKey) await forget(users, username, device.cognitoDeviceKey, log);
  if (record.lease?.installationId === device.installationId && (await table.releaseLease(userId, device.installationId)) === "written") log.info("session released", { removedDevice: true });
  try {
    const unpaired = await cutOffComputer({ phones: phones(), relay: relay(), log, now }, userId, device.installationId);
    if (unpaired) log.info("phones unpaired", { removedDevice: true, pairs: unpaired });
  } catch (err) {
    log.warn("phones not unpaired", { error: err instanceof Error ? err.message : String(err) });
  }
}

/** Runs `attempt` until it answers, or a few times while what it decided on keeps changing under it (another request's write). */
export async function settled<T>(attempt: (round: number) => Promise<T | "conflict">): Promise<T> {
  for (let round = 0; round < 4; round++) {
    const outcome = await attempt(round);
    if (outcome !== "conflict") return outcome;
  }
  throw new Error("The account's items kept changing under the request");
}
