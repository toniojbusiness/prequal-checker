import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type AccountRecord, type Accounts, accountsFromEnvironment, type DeviceItem } from "../lib/accounts.ts";
import type { Caller } from "../lib/caller.ts";
import { deviceDeps, type DeviceRouteOptions, forget, settled } from "../lib/deviceRoutes.ts";
import { deviceDetails, deviceOf, deviceView, removed, standingOf } from "../lib/devices.ts";
import { json, jsonBody, type Response, route, timestamp } from "../lib/http.ts";
import type { Limits } from "../lib/plans.ts";

/**
 * POST /devices/register (docs/api-contract.md), behind the account checks: makes the asking
 * installation one of the account's devices, ACTIVE at once and bound to the Cognito device of this
 * sign-in, within the plan's limit (one transaction, the limit its condition). The password that
 * signed in is the proof: no code is emailed. A device this sign-in doesn't hold yet (another
 * sign-in's, or a PENDING one left from before codes were dropped) is taken by it, using none of
 * the plan's others, and the sign-in it was bound to can't refresh from then on. Registering an
 * active device again only says it was seen.
 */
export function registerHandler(accounts: () => Accounts, options: DeviceRouteOptions = {}) {
  const { now, users, log } = deviceDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedAccount(
      accounts,
      async ({ event, caller, record, limits }) => {
        const details = deviceDetails(jsonBody(event));
        if (!details) return json(400, { error: "bad_request", message: 'The body is {"platform", "appVersion", "label"?}' });
        if (!caller.installationId) return json(400, { error: "bad_request", message: "X-Installation-Id is the installation's id" });
        if (!caller.deviceKey) return json(400, { error: "bad_request", message: "This sign-in isn't bound to a Cognito device: sign in again" });
        const ask: Ask = { caller: caller as Ask["caller"], details, limits: await limits() };
        const table = accounts();
        return settled((round) => (round === 0 ? Promise.resolve(record) : table.record(caller.userId)).then((current) => registerOnce(table, current, ask)));
      },
      { device: "any", now },
    ),
  );

  async function registerOnce(table: Accounts, record: AccountRecord, { caller, details, limits }: Ask): Promise<Response | "conflict"> {
    const stamp = timestamp(now());
    const { userId, installationId } = caller;
    const standing = standingOf(record, caller);
    const device = deviceOf(record, installationId);

    if (standing === "REMOVED") return removed();
    if (standing === "ACTIVE" && device) {
      if ((await table.touchDevice(userId, installationId, { cognitoDeviceKey: caller.deviceKey, at: stamp, details })) === "conflict") return "conflict";
      return json(200, { device: deviceView({ ...device, ...details, lastSeenAt: stamp }) });
    }

    // One of the plan's already: another sign-in's (the same installation signed in anew, or its id
    // copied to another computer), or PENDING from before codes were dropped. This sign-in takes it.
    if (device && device.status !== "REMOVED") {
      const from = { status: device.status, cognitoDeviceKey: device.cognitoDeviceKey ?? null };
      if ((await table.rebindDevice(userId, { installationId, from, cognitoDeviceKey: caller.deviceKey, at: stamp, details })) === "conflict") return "conflict";
      // The sign-in it was bound to before can't refresh from now on.
      if (from.cognitoDeviceKey && from.cognitoDeviceKey !== caller.deviceKey) await forget(users, caller.username, from.cognitoDeviceKey, log);
      log.info("device taken by a new sign-in", { was: from.status });
      return json(200, { device: deviceView({ ...device, ...details, status: "ACTIVE", cognitoDeviceKey: caller.deviceKey, verifiedAt: stamp, lastSeenAt: stamp }) });
    }

    if (limits.maxDevices !== null && (record.account?.activeDevices ?? 0) >= limits.maxDevices) {
      log.info("device limit reached", { maxDevices: limits.maxDevices });
      return json(409, { error: "device_limit_reached", maxDevices: limits.maxDevices });
    }
    const added: DeviceItem = { installationId, status: "ACTIVE", ...details, registeredAt: stamp, verifiedAt: stamp, lastSeenAt: stamp, cognitoDeviceKey: caller.deviceKey };
    const written = await table.registerDevice(userId, { version: Number(record.account?.version ?? 0), device: added, was: device ? "REMOVED" : null, maxDevices: limits.maxDevices });
    if (written === "conflict") return "conflict";
    log.info("device registered", { returning: !!device });
    return json(200, { device: deviceView(added) });
  }
}

/** What a registration asks for, checked. */
interface Ask {
  caller: Caller & { installationId: string; deviceKey: string };
  details: NonNullable<ReturnType<typeof deviceDetails>>;
  limits: Limits;
}

export const handler = registerHandler(accountsFromEnvironment);
