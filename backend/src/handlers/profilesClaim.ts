import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { deviceDeps, type DeviceRouteOptions, settled } from "../lib/deviceRoutes.ts";
import { json, jsonBody, route, timestamp } from "../lib/http.ts";
import { FINGERPRINT, profileKeyOf } from "../lib/profiles.ts";

/**
 * POST /profiles/claim {fingerprint} (docs/api-contract.md), behind the account checks, from an
 * active device: claims the person whose fingerprint the app derived (profiles.ts) against the
 * plan's people, keyed again with the backend's secret before it is kept. A person claimed before
 * answers `new: false` and uses nothing; past the plan's, 409 profile_limit_reached.
 */
export function claimHandler(accounts: () => Accounts, options: DeviceRouteOptions = {}) {
  const { now, secret, log } = deviceDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedAccount(
      accounts,
      async ({ event, caller, record, limits }) => {
        const fingerprint = jsonBody(event)?.fingerprint;
        if (typeof fingerprint !== "string" || !FINGERPRINT.test(fingerprint)) return json(400, { error: "bad_request", message: 'The body is {"fingerprint": "<the profile\'s fingerprint, base64url>"}' });
        const max = (await limits()).maxProfiles;
        const key = profileKeyOf(fingerprint, await secret());
        const table = accounts();
        const answer = (isNew: boolean, used: number) => json(200, { profile: { new: isNew }, profiles: { used, max } });
        return settled(async (round) => {
          const current = round === 0 ? record : await table.record(caller.userId);
          const used = Number(current.account?.activeProfiles ?? 0);
          if (current.profiles.some((profile) => profile.key === key)) return answer(false, used);
          const outcome = await table.claimProfile(caller.userId, { key, at: timestamp(now()), installationId: caller.installationId, maxProfiles: max });
          if (outcome === "limit") {
            log.info("profile limit reached", { maxProfiles: max });
            return json(409, { error: "profile_limit_reached", max });
          }
          if (outcome === "exists") return "conflict";
          log.info("profile claimed", { used: used + 1, max });
          return answer(true, used + 1);
        });
      },
      { now },
    ),
  );
}

export const handler = claimHandler(accountsFromEnvironment);
