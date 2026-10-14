import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { signedIn } from "../lib/caller.ts";
import { removed, standingOf } from "../lib/devices.ts";
import { type Response, route } from "../lib/http.ts";
import { log as defaultLog, type Log } from "../lib/log.ts";
import { sessionState } from "../lib/session.ts";

/** 204: nothing to say. */
const NO_CONTENT: Response = { statusCode: 204, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } };

/**
 * DELETE /sessions/lease (docs/api-contract.md): gives the account's session up, as the app quits or
 * signs out, so another computer can take it at once rather than when its lease runs out. Only the
 * installation that holds it, from the sign-in its device is bound to, can: anything else changes
 * nothing, and answers 204 just the same. No account check: an expired account can still let go.
 * A removed device's sign-in is refused, as on every route (403 device_removed).
 */
export function releaseHandler(accounts: () => Accounts, options: { now?: () => Date; log?: Log } = {}) {
  const now = options.now ?? (() => new Date());
  const log = options.log ?? defaultLog;
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    signedIn(async ({ caller }) => {
      const table = accounts();
      const record = await table.record(caller.userId);
      const standing = standingOf(record, caller);
      if (standing === "REMOVED") return removed();
      if (standing !== "ACTIVE" || sessionState(record, caller, now()) !== "HELD") return NO_CONTENT;
      // Conditional on its holding it still: one another computer took meanwhile stays theirs.
      if ((await table.releaseLease(caller.userId, caller.installationId as string)) === "written") log.info("session released");
      return NO_CONTENT;
    }),
  );
}

export const handler = releaseHandler(accountsFromEnvironment);
