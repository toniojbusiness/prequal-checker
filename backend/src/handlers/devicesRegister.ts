import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type AccountRecord, type Accounts, accountsFromEnvironment, type DeviceItem } from "../lib/accounts.ts";
import type { Caller } from "../lib/caller.ts";
import { computerKeyOf } from "../lib/computers.ts";
import { deviceDeps, type DeviceRouteOptions, forget, settled, signOff } from "../lib/deviceRoutes.ts";
import { activeOn, deviceDetails, deviceOf, deviceView, duplicatesOf, removed, standingOf } from "../lib/devices.ts";
import { json, jsonBody, type Response, route, timestamp } from "../lib/http.ts";
import { phoneDeps, type PhoneRouteOptions } from "../lib/phoneRoutes.ts";
import type { Limits } from "../lib/plans.ts";

/**
 * POST /devices/register (docs/api-contract.md), behind the account checks: makes the asking
 * installation one of the account's devices, ACTIVE at once and bound to the Cognito device of this
 * sign-in, within the plan's limit (one transaction, the limit its condition). The password that
 * signed in is the proof: no code is emailed. A device this sign-in doesn't hold yet (another
 * sign-in's, or a PENDING one left from before codes were dropped) is taken by it, using none of
 * the plan's others, and the sign-in it was bound to can't refresh from then on. Registering an
 * active device again only says it was seen.
 *
 * Each device keeps the computer it registers from (the app's X-Machine-Key, keyed again with the
 * backend's secret: computers.ts). An installation new to the account on a computer one of its
 * active devices is on (the app installed again, or its data deleted) replaces that device, in the
 * same transaction: one computer, one of the plan's devices, so neither the limit nor a swap. And
 * active devices on the same computer as another (from before this) are tidied as any of the
 * account's installations registers: the asking one, or else the one seen last, is kept. A device
 * removed so is signed out as a removal signs it out (signOff).
 */
export function registerHandler(accounts: () => Accounts, options: DeviceRouteOptions & Pick<PhoneRouteOptions, "phones" | "relay"> = {}) {
  const { now, secret, users, log } = deviceDeps(options);
  const { phones, relay } = phoneDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedAccount(
      accounts,
      async ({ event, caller, record, limits }) => {
        const details = deviceDetails(jsonBody(event));
        if (!details) return json(400, { error: "bad_request", message: 'The body is {"platform", "appVersion", "label"?}' });
        if (!caller.installationId) return json(400, { error: "bad_request", message: "X-Installation-Id is the installation's id" });
        if (!caller.deviceKey) return json(400, { error: "bad_request", message: "This sign-in isn't bound to a Cognito device: sign in again" });
        const computer = caller.machineKey ? computerKeyOf(caller.machineKey, await secret()) : null;
        const ask: Ask = { caller: caller as Ask["caller"], details, limits: await limits(), computer };
        const table = accounts();
        return settled((round) => (round === 0 ? Promise.resolve(record) : table.record(caller.userId)).then((current) => registerOnce(table, current, ask)));
      },
      { device: "any", now },
    ),
  );

  async function registerOnce(table: Accounts, record: AccountRecord, ask: Ask): Promise<Response | "conflict"> {
    const { caller, details, limits, computer } = ask;
    const at = now();
    const stamp = timestamp(at);
    const { userId, installationId } = caller;
    const standing = standingOf(record, caller);
    const device = deviceOf(record, installationId);

    if (standing === "REMOVED") return removed();
    // Active devices on the same computer as another, from before each kept its computer: one of each computer's kept.
    const duplicates = duplicatesOf(record, { installationId, computer });
    if (duplicates.length > 0) {
      const retirement = { version: Number(record.account?.version ?? 0), devices: duplicates.map(({ device: { installationId: retired }, keptBy }) => ({ installationId: retired, keptBy })), at: stamp };
      if ((await table.retireDevices(userId, retirement)) === "conflict") return "conflict";
      for (const { device: retired } of duplicates) await signOff({ table, users, phones, relay, log, now: at }, caller.username, userId, record, retired);
      log.info("devices on the same computer tidied", { removed: duplicates.length });
      return registerOnce(table, await table.record(userId), ask);
    }

    if (standing === "ACTIVE" && device) {
      if ((await table.touchDevice(userId, installationId, { cognitoDeviceKey: caller.deviceKey, at: stamp, details, ...(computer ? { computer } : {}) })) === "conflict") return "conflict";
      return json(200, { device: deviceView({ ...device, ...details, lastSeenAt: stamp }) });
    }

    // One of the plan's already: another sign-in's (the same installation signed in anew, or its id
    // copied to another computer), or PENDING from before codes were dropped. This sign-in takes it.
    if (device && device.status !== "REMOVED") {
      const from = { status: device.status, cognitoDeviceKey: device.cognitoDeviceKey ?? null };
      if ((await table.rebindDevice(userId, { installationId, from, cognitoDeviceKey: caller.deviceKey, at: stamp, details, ...(computer ? { computer } : {}) })) === "conflict") return "conflict";
      // The sign-in it was bound to before can't refresh from now on.
      if (from.cognitoDeviceKey && from.cognitoDeviceKey !== caller.deviceKey) await forget(users, caller.username, from.cognitoDeviceKey, log);
      log.info("device taken by a new sign-in", { was: from.status });
      return json(200, { device: deviceView({ ...device, ...details, status: "ACTIVE", cognitoDeviceKey: caller.deviceKey, verifiedAt: stamp, lastSeenAt: stamp }) });
    }

    // New to the account, or a removed one signed in anew: on a computer one of its devices is on, it replaces that one.
    const replaced = activeOn(record, computer, installationId);
    if (replaced.length === 0 && limits.maxDevices !== null && (record.account?.activeDevices ?? 0) >= limits.maxDevices) {
      log.info("device limit reached", { maxDevices: limits.maxDevices });
      return json(409, { error: "device_limit_reached", maxDevices: limits.maxDevices });
    }
    const added: DeviceItem = { installationId, status: "ACTIVE", ...details, registeredAt: stamp, verifiedAt: stamp, lastSeenAt: stamp, cognitoDeviceKey: caller.deviceKey, ...(computer ? { computer } : {}) };
    const registration = { version: Number(record.account?.version ?? 0), device: added, was: device ? ("REMOVED" as const) : null, maxDevices: limits.maxDevices, replacing: replaced.map((old) => old.installationId) };
    if ((await table.registerDevice(userId, registration)) === "conflict") return "conflict";
    for (const old of replaced) await signOff({ table, users, phones, relay, log, now: at }, caller.username, userId, record, old);
    log.info("device registered", { returning: !!device, replaced: replaced.length });
    return json(200, { device: deviceView(added) });
  }
}

/** What a registration asks for, checked: and the computer it comes from (DeviceItem.computer), where the app sent its machine key. */
interface Ask {
  caller: Caller & { installationId: string; deviceKey: string };
  details: NonNullable<ReturnType<typeof deviceDetails>>;
  limits: Limits;
  computer: string | null;
}

export const handler = registerHandler(accountsFromEnvironment);
