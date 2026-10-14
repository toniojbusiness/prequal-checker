import type { TesterItem } from "./accounts.ts";

/**
 * The two kinds of account no plan limits (docs/aws-architecture.md, "The owner and testers"):
 *
 * - **The owner's**: unrestricted (no trial or plan checks, no computer, people or removal limits)
 *   and never billed. An account is the owner's when it is in the user pool's OWNER_GROUP, which
 *   only the administrator's script puts it in, run with the operator's own AWS credentials: no
 *   function may change a user's groups, so nothing in the app or the API can grant the role. The
 *   backend reads it from the access token's `cognito:groups` claim, which Cognito signs and API
 *   Gateway's authorizer checks, never from anything the app sends.
 * - **A tester's**: given by the owner (POST /admin/testers), free Pro-level access, never billed,
 *   until the grant's end or its cancelling. Its TESTER item, in the account's own partition, is read
 *   with the rest of the account at every request, so a cancelled grant ends at the next one.
 *
 * Both still need a verified device for every route that does something, so a password alone is
 * never enough, and accept the terms like anyone.
 */

/** The Cognito group of the owner's account. */
export const OWNER_GROUP = "owners";

/**
 * The groups an access token's `cognito:groups` claim names. API Gateway's JWT authorizer hands a
 * list claim to the function as one string, "[owners testers]"; a list, or a JSON list in a string,
 * is read as well. Anything else names none.
 */
export function groupsIn(claim: unknown): string[] {
  if (Array.isArray(claim)) return claim.filter((group): group is string => typeof group === "string" && group.length > 0);
  if (typeof claim !== "string") return [];
  const text = claim.trim();
  if (text.startsWith("[\"")) {
    try {
      return groupsIn(JSON.parse(text) as unknown);
    } catch {
      return [];
    }
  }
  return text
    .replace(/^\[|\]$/g, "")
    .split(/[\s,]+/)
    .filter(Boolean);
}

/** How a tester's grant stands at `now`: running, past its end, or cancelled. */
export type GrantState = "ACTIVE" | "ENDED" | "CANCELLED";

/** The state of `grant` at `now`. An end that isn't a time ends it: a grant only runs while it is sure to. */
export function grantState(grant: Pick<TesterItem, "endsAt" | "cancelledAt">, now: Date): GrantState {
  if (grant.cancelledAt) return "CANCELLED";
  if (grant.endsAt === undefined || grant.endsAt === null) return "ACTIVE";
  return now.getTime() < Date.parse(grant.endsAt) ? "ACTIVE" : "ENDED";
}
