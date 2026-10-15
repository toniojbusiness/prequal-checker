import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { deviceDeps, type DeviceRouteOptions, settled } from "../lib/deviceRoutes.ts";
import { json, jsonBody, route, timestamp } from "../lib/http.ts";
import { FINGERPRINT, profileKeyOf } from "../lib/profiles.ts";

/** The most fingerprints a claim may say it replaces: the profile's own with its SSN, its date of birth, or both left out. */
const MOST_REPLACED = 3;

/**
 * POST /profiles/claim {fingerprint, partial?, replaces?} (docs/api-contract.md), behind the
 * account checks, from an active device: claims the person whose fingerprint the app derived
 * (profiles.ts) against the plan's people, keyed again with the backend's secret before it is kept.
 * A person claimed before answers `new: false` and uses nothing; past the plan's, 409
 * profile_limit_reached. `partial`: the fingerprint is of the profile's name and address, without
 * its SSN or date of birth or one of them. `replaces`: the same profile's fingerprints with less of
 * it, one of which may be claimed as partial: that claim is moved to this key, so a person who adds
 * an SSN or date of birth is still one person; any other of them claimed is given back.
 */
export function claimHandler(accounts: () => Accounts, options: DeviceRouteOptions = {}) {
  const { now, secret, log } = deviceDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedAccount(
      accounts,
      async ({ event, caller, record, limits }) => {
        const body = jsonBody(event);
        const fingerprint = body?.fingerprint;
        const partial = body?.partial ?? false;
        const replaces = body?.replaces ?? [];
        const fingerprints = (list: unknown): list is string[] => Array.isArray(list) && list.length <= MOST_REPLACED && list.every((f) => typeof f === "string" && FINGERPRINT.test(f));
        if (typeof fingerprint !== "string" || !FINGERPRINT.test(fingerprint) || typeof partial !== "boolean" || !fingerprints(replaces)) {
          return json(400, { error: "bad_request", message: 'The body is {"fingerprint": "<the profile\'s fingerprint, base64url>", "partial"?: true, "replaces"?: ["<fingerprint>", …up to 3]}' });
        }
        const max = (await limits()).maxProfiles;
        const keyed = await secret();
        const key = profileKeyOf(fingerprint, keyed);
        const replaced = new Set(replaces.map((f) => profileKeyOf(f, keyed)));
        replaced.delete(key);
        const table = accounts();
        const answer = (isNew: boolean, used: number) => json(200, { profile: { new: isNew }, profiles: { used, max } });
        return settled(async (round) => {
          const current = round === 0 ? record : await table.record(caller.userId);
          const used = Number(current.account?.activeProfiles ?? 0);
          const claimed = current.profiles.some((profile) => profile.key === key);
          // The person's partial claims: the first moves to this key, the others (and all, where it is claimed already) are given back.
          const partials = current.profiles.filter((profile) => profile.partial && replaced.has(profile.key));
          if (partials.length) {
            if (!claimed && (await table.rekeyProfile(caller.userId, { from: partials[0]!.key, to: key, at: timestamp(now()), installationId: caller.installationId, partial })) !== "rekeyed") return "conflict";
            const dropped = claimed ? partials : partials.slice(1);
            for (const extra of dropped) if ((await table.dropProfile(caller.userId, extra.key)) === "conflict") return "conflict";
            log.info("profile re-keyed", { used: used - dropped.length, max });
            return answer(false, used - dropped.length);
          }
          if (claimed) return answer(false, used);
          const outcome = await table.claimProfile(caller.userId, { key, at: timestamp(now()), installationId: caller.installationId, maxProfiles: max, ...(partial ? { partial } : {}) });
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
