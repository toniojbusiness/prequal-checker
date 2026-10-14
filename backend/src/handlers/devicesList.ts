import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { deviceView, swapsLeft } from "../lib/devices.ts";
import { json, route } from "../lib/http.ts";

/**
 * GET /devices (docs/api-contract.md), behind the account checks: the account's devices in use or
 * waiting on their code (not those removed), the asking installation marked `current`, and what
 * the plan allows: its devices, and its removals in 30 days, how many are left and when the next
 * frees up. Any installation may ask, so a new computer refused for the limit can see which to remove.
 */
export function listHandler(accounts: () => Accounts, now: () => Date = () => new Date()) {
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedAccount(
      accounts,
      async ({ caller, record, limits }) => {
        const allowed = await limits();
        const swaps = swapsLeft(record.account, allowed.swapsPer30Days, now());
        const devices = record.devices
          .filter((device) => device.status !== "REMOVED")
          .sort((a, b) => (a.registeredAt ?? "").localeCompare(b.registeredAt ?? ""))
          .map((device) => deviceView(device, device.installationId === caller.installationId));
        return json(200, { devices, limits: { maxDevices: allowed.maxDevices, used: devices.length, swapsPer30Days: allowed.swapsPer30Days, swapsLeft: swaps.left, nextSwapAt: swaps.nextSwapAt } });
      },
      { device: "any", now },
    ),
  );
}

export const handler = listHandler(accountsFromEnvironment);
