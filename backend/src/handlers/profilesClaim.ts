import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type Accounts, accountsFromEnvironment, type ProfileClaimItem } from "../lib/accounts.ts";
import { deviceDeps, type DeviceRouteOptions, settled } from "../lib/deviceRoutes.ts";
import { json, jsonBody, type Response, route, timestamp } from "../lib/http.ts";
import {
  anchorKeyOf,
  type ClaimAsked,
  claimKind,
  correctionsLeft,
  FINGERPRINT,
  newPersonId,
  type Part,
  PARTS,
  personOf,
  personSwapsLeft,
  profileKeyOf,
  recentCorrections,
  recentPersonSwaps,
  releasedBySwap,
} from "../lib/profiles.ts";
import { CODE } from "../lib/runs.ts";

/** The most fingerprints a claim may say it replaces: the profile's own with its SSN, its date of birth, or both left out. */
const MOST_REPLACED = 3;

/** The most of the app's other profiles a claim may name to keep (`keep`): far more than any plan's people. */
const MOST_KEPT = 50;

const BODY = 'The body is {"fingerprint": "<the profile\'s fingerprint, base64url>", "profile": "<the profile\'s code>", "partial"?: true, "parts"?: ["dateOfBirth" | "ssn"], "replaces"?: ["<fingerprint>", …up to 3], "anchor"?: "<fingerprint>", "swap"?: true, "keep"?: ["<profile code>", …]}';

/**
 * POST /profiles/claim (docs/api-contract.md), behind the account checks, from an active device:
 * claims the person whose fingerprint the app derived (profiles.ts) for the profile `profile` (its
 * code, as POST /runs has it) against the plan's people, keyed again with the backend's secret
 * before it is kept. The same person claimed before answers `new: false` and uses nothing (and is
 * the profile's person from then on). A profile edited into another person is a new person: one of
 * the plan's people, or past them 409 profile_limit_reached, unless the request asks for a `swap`,
 * which gives up a person claimed before (releasedBySwap) for it, one of the plan's swapsPer30Days
 * person swaps. Without counting a new person, a claim is moved only where the same profile is the
 * same person with more (a partial claim it `replaces`, with strictly fewer of the date of birth
 * and SSN), or with its name corrected (the same `anchor`, the fingerprint of its date of birth and
 * SSN), within the plan's swapsPer30Days corrections in 30 days.
 */
export function claimHandler(accounts: () => Accounts, options: DeviceRouteOptions = {}) {
  const { now, secret, log } = deviceDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedAccount(
      accounts,
      async ({ event, caller, record, limits }) => {
        const body = jsonBody(event);
        const fingerprint = body?.fingerprint;
        const profile = body?.profile;
        const partial = body?.partial ?? false;
        const parts = body?.parts ?? [];
        const replaces = body?.replaces ?? [];
        const anchor = body?.anchor;
        const swap = body?.swap ?? false;
        const keep = body?.keep ?? [];
        const fingerprints = (list: unknown): list is string[] => Array.isArray(list) && list.length <= MOST_REPLACED && list.every((f) => typeof f === "string" && FINGERPRINT.test(f));
        const codes = (list: unknown): list is string[] => Array.isArray(list) && list.length <= MOST_KEPT && list.every((c) => typeof c === "string" && CODE.test(c));
        // A partial fingerprint holds fewer than both parts; a whole one names none, and only it has an anchor.
        const partsOk = Array.isArray(parts) && parts.every((p) => (PARTS as readonly unknown[]).includes(p)) && new Set(parts).size === parts.length && (partial === true ? parts.length < PARTS.length : parts.length === 0);
        if (
          typeof fingerprint !== "string" ||
          !FINGERPRINT.test(fingerprint) ||
          typeof profile !== "string" ||
          !CODE.test(profile) ||
          typeof partial !== "boolean" ||
          !partsOk ||
          !fingerprints(replaces) ||
          (anchor !== undefined && (typeof anchor !== "string" || !FINGERPRINT.test(anchor) || partial)) ||
          typeof swap !== "boolean" ||
          !codes(keep)
        ) {
          return json(400, { error: "bad_request", message: BODY });
        }
        const allowed = await limits();
        const max = allowed.maxProfiles;
        const keyed = await secret();
        const asked: ClaimAsked = {
          key: profileKeyOf(fingerprint, keyed),
          profile,
          partial,
          parts: partial ? new Set(parts as Part[]) : new Set(PARTS),
          replaces: new Set(replaces.map((f) => profileKeyOf(f, keyed))),
          anchor: anchor ? anchorKeyOf(anchor, keyed) : null,
        };
        asked.replaces.delete(asked.key);
        const kept = new Set(keep);
        kept.delete(profile);
        const table = accounts();
        return settled<Response>(async (round) => {
          const current = round === 0 ? record : await table.record(caller.userId);
          const at = now();
          const used = Number(current.account?.activeProfiles ?? 0);
          const swaps = personSwapsLeft(current.account, allowed.swapsPer30Days, at);
          const answer = (isNew: boolean, change: "new" | "same" | "completed" | "corrected" | "swapped", swapsLeft = swaps.left) =>
            json(200, { profile: { new: isNew, change }, profiles: { used, max, swapsLeft, swapsPer30Days: allowed.swapsPer30Days } });
          const claim = (from: ProfileClaimItem | null): ProfileClaimItem => ({
            key: asked.key,
            claimedAt: timestamp(at),
            ...(caller.installationId ? { installationId: caller.installationId } : {}),
            ...(partial ? { partial: true as const, parts: PARTS.filter((p) => asked.parts.has(p)) } : {}),
            profile,
            person: from ? personOf(from) : newPersonId(),
            ...(asked.anchor ? { anchor: asked.anchor } : {}),
          });
          const kind = claimKind(current, asked, correctionsLeft(current.account, allowed.swapsPer30Days, at));
          switch (kind.kind) {
            case "same": {
              // The profile's person from now on: what a swap or a correction of it goes by.
              const anchorMissing = !!asked.anchor && !kind.claim.anchor;
              if ((kind.claim.profile !== profile || anchorMissing) && (await table.rebindProfile(caller.userId, asked.key, { profile, ...(anchorMissing ? { anchor: asked.anchor! } : {}) })) === "conflict") return "conflict";
              return answer(false, "same");
            }
            case "completed": {
              if ((await table.moveProfile(caller.userId, { from: kind.from, to: claim(kind.from) })) === "conflict") return "conflict";
              log.info("profile completed", { used, max });
              return answer(false, "completed");
            }
            case "corrected": {
              const times = [...recentCorrections(current.account, at), timestamp(at)];
              const counted = { version: Number(current.account?.version ?? 0), field: "recentCorrections" as const, times };
              if ((await table.moveProfile(caller.userId, { from: kind.from, to: claim(kind.from), counted })) === "conflict") return "conflict";
              log.info("profile corrected", { used, max, corrections: times.length });
              return answer(false, "corrected");
            }
            case "new":
              break;
          }
          const outcome = await table.claimProfile(caller.userId, claim(null), max);
          if (outcome === "exists") return "conflict";
          if (outcome === "claimed") {
            log.info("profile claimed", { used: used + 1, max });
            return json(200, { profile: { new: true, change: "new" }, profiles: { used: used + 1, max, swapsLeft: swaps.left, swapsPer30Days: allowed.swapsPer30Days } });
          }
          // The plan's people all claimed: a new person only by giving one of them up.
          const released = releasedBySwap(current, profile, kept);
          const refused = { error: "profile_limit_reached", max, swapsLeft: swaps.left, swapsPer30Days: allowed.swapsPer30Days, nextSwapAt: swaps.nextSwapAt, replaceable: released !== null };
          if (!swap || !released) {
            log.info("profile limit reached", { maxProfiles: max, swap });
            return json(409, refused);
          }
          if (swaps.left === 0) {
            log.info("profile swap limit reached", { swapsPer30Days: allowed.swapsPer30Days });
            return json(409, { error: "profile_swap_limit_reached", max, swapsPer30Days: allowed.swapsPer30Days, nextSwapAt: swaps.nextSwapAt });
          }
          const times = [...recentPersonSwaps(current.account, at), timestamp(at)];
          const counted = { version: Number(current.account?.version ?? 0), field: "recentPersonSwaps" as const, times };
          if ((await table.moveProfile(caller.userId, { from: released, to: claim(null), counted })) === "conflict") return "conflict";
          const left = swaps.left === null ? null : swaps.left - 1;
          log.info("profile swapped", { used, max, swapsLeft: left });
          return answer(true, "swapped", left);
        });
      },
      { now },
    ),
  );
}

export const handler = claimHandler(accountsFromEnvironment);
