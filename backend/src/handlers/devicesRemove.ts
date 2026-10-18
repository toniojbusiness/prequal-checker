import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { INSTALLATION_ID } from "../lib/caller.ts";
import { deviceDeps, type DeviceRouteOptions, forget, settled } from "../lib/deviceRoutes.ts";
import { deviceOf, deviceView, recentSwaps, swapsLeft } from "../lib/devices.ts";
import { json, route, timestamp } from "../lib/http.ts";
import { cutOffComputer, phoneDeps, type PhoneRouteOptions } from "../lib/phoneRoutes.ts";

/**
 * DELETE /devices/{installationId} (docs/api-contract.md), behind the account checks: removes a
 * device, within the plan's removals in 30 days (one transaction on the account's version, access
 * pattern 4). An active device's removal is one of them; a PENDING one's (left from before codes
 * were dropped), which never was in use, isn't. It is signed out at once: every route refuses its sign-in (403 device_removed), and
 * Cognito forgets its device, so its refresh token is refused; and the session, if it held it, is
 * free for another computer at once; and it is cut off from its paired phones (phoneRoutes.ts,
 * cutOffComputer): its pairs undone, each phone told, and its connections to the phone relay closed.
 * Removing a removed device again answers as the first time, using nothing.
 */
export function removeHandler(accounts: () => Accounts, options: DeviceRouteOptions & Pick<PhoneRouteOptions, "phones" | "relay"> = {}) {
  const { now, users, log } = deviceDeps(options);
  const { phones, relay } = phoneDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedAccount(
      accounts,
      async ({ event, caller, record, limits }) => {
        const target = event.pathParameters?.installationId?.toLowerCase();
        if (!target || !INSTALLATION_ID.test(target)) return json(404, { error: "device_not_found" });
        const allowed = (await limits()).swapsPer30Days;
        const table = accounts();
        return settled(async (round) => {
          const current = round === 0 ? record : await table.record(caller.userId);
          const at = now();
          const device = deviceOf(current, target);
          if (!device) return json(404, { error: "device_not_found" });
          if (device.status === "REMOVED") return json(200, { device: deviceView(device), swapsLeft: swapsLeft(current.account, allowed, at).left });
          const used = recentSwaps(current.account, at);
          if (device.status === "ACTIVE") {
            // With no limit (the owner's), left is null: any removal is allowed.
            const { left, nextSwapAt } = swapsLeft(current.account, allowed, at);
            if (left === 0) {
              log.info("swap limit reached", { swapsPer30Days: allowed });
              return json(409, { error: "swap_limit_reached", nextSwapAt });
            }
          }
          const stamp = timestamp(at);
          const swaps = device.status === "ACTIVE" ? [...used, stamp] : used;
          const from = device.status === "ACTIVE" ? "ACTIVE" : "PENDING";
          if ((await table.removeDevice(caller.userId, { version: Number(current.account?.version ?? 0), installationId: target, from, at: stamp, recentSwaps: swaps })) === "conflict") return "conflict";
          if (device.cognitoDeviceKey) await forget(users, caller.username, device.cognitoDeviceKey, log);
          // Its lease, if it held the session, conditional on its holding it still: it could renew it no more.
          if (current.lease?.installationId === target && (await table.releaseLease(caller.userId, target)) === "written") log.info("session released", { removedDevice: true });
          // Never what fails the removal: the computer's routes refuse it already, and API Gateway closes a connection within 2 hours.
          try {
            const unpaired = await cutOffComputer({ phones: phones(), relay: relay(), log, now: at }, caller.userId, target);
            if (unpaired) log.info("phones unpaired", { removedDevice: true, pairs: unpaired });
          } catch (err) {
            log.warn("phones not unpaired", { error: err instanceof Error ? err.message : String(err) });
          }
          const left = allowed === null ? null : Math.max(0, allowed - swaps.length);
          log.info("device removed", { was: from, swapsLeft: left });
          return json(200, { device: deviceView({ ...device, status: "REMOVED", removedAt: stamp }), swapsLeft: left });
        });
      },
      { device: "any", now },
    ),
  );
}

export const handler = removeHandler(accountsFromEnvironment);
