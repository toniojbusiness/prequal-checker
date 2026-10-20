import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment, type TesterItem } from "../lib/accounts.ts";
import { isTime, json, jsonBody, route, timestamp } from "../lib/http.ts";
import { audited, limitSettingsOf, limitsOfAccount } from "../lib/limits.ts";
import { emailOf, ownerRoute, testerDeps, type TesterRouteOptions, testerView } from "../lib/testers.ts";

/**
 * POST /admin/testers {email, endsAt?, limits?} (docs/api-contract.md), the owner's alone: makes the
 * account of `email` a tester, with free Pro-level access until `endsAt` (none: until cancelled), and
 * with `limits` its people and computers (limits.ts; none given: as they are). An email
 * with no account gets one, with a temporary password and no email sent: the answer carries the
 * password, once, for the owner to hand on, and the app's sign-in asks the tester to change it. An
 * account already there (in use, or invited before and never signed in) is made a tester as it is.
 * The grant, its limits and its record (who, what, when; never the password) are written together. Granting a tester again replaces its grant: a new end, or one cancelled given back.
 */
export function createHandler(accounts: () => Accounts, options: TesterRouteOptions = {}) {
  const { now, directory, log } = testerDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    ownerRoute(
      accounts,
      async ({ event, caller }) => {
        const body = jsonBody(event);
        const email = emailOf(body?.email);
        const until = body?.endsAt;
        const limits = body?.limits === undefined ? undefined : limitSettingsOf(body.limits);
        if (!email || (until !== undefined && until !== null && !isTime(until)) || limits === null) {
          return json(400, { error: "bad_request", message: 'The body is {"email": "<the tester\'s email>", "endsAt"?: "<an ISO 8601 time in UTC>", "limits"?: {"maxProfiles": <1 to 999> | null | "plan", "maxDevices": <1 to 999> | null | "plan"}}' });
        }
        const at = now();
        const endsAt = typeof until === "string" ? timestamp(new Date(until)) : null;
        if (endsAt && Date.parse(endsAt) <= at.getTime()) return json(400, { error: "tester_end_past", message: "endsAt is past: give a time ahead, or none for no end" });

        let account;
        try {
          account = await directory.invite(email);
        } catch (err) {
          // An address Cognito won't take (it checks more than the shape here).
          if ((err as { name?: string }).name === "InvalidParameterException") return json(400, { error: "tester_email_invalid", message: "That email can't be used for an account" });
          throw err;
        }
        if (account.userId === caller.userId) return json(400, { error: "tester_is_owner", message: "That's the owner's own account" });

        const stamp = timestamp(at);
        const invited = account.temporaryPassword !== null;
        const grant: TesterItem = { grantedBy: caller.userId, grantedAt: stamp, ...(endsAt ? { endsAt } : {}) };
        const table = accounts();
        const audit = { at: stamp, actor: caller.userId, action: account.created ? ("tester.invite" as const) : ("tester.grant" as const), target: account.userId, endsAt: endsAt ?? "none", invited, ...(limits ? { maxProfiles: audited(limits.maxProfiles), maxDevices: audited(limits.maxDevices) } : {}) };
        await table.grantTester(account.userId, grant, audit, limits ? { settings: limits, at: stamp, by: caller.userId } : undefined);
        log.info("tester granted", { created: account.created, invited, ends: endsAt !== null, ...(limits ? { maxProfiles: audited(limits.maxProfiles), maxDevices: audited(limits.maxDevices) } : {}) });
        return json(200, {
          tester: testerView({ ...grant, userId: account.userId }, { email, signedIn: account.signedIn }, at, await limitsOfAccount(table, await table.record(account.userId), at)),
          invited,
          ...(account.temporaryPassword ? { temporaryPassword: account.temporaryPassword } : {}),
        });
      },
      { now, log },
    ),
  );
}

export const handler = createHandler(accountsFromEnvironment);
