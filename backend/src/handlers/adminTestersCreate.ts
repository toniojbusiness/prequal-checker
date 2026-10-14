import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment, type TesterItem } from "../lib/accounts.ts";
import { isTime, json, jsonBody, route, timestamp } from "../lib/http.ts";
import { emailOf, ownerRoute, testerDeps, type TesterRouteOptions, testerView } from "../lib/testers.ts";

/**
 * POST /admin/testers {email, endsAt?} (docs/api-contract.md), the owner's alone: makes the account
 * of `email` a tester, with free Pro-level access until `endsAt` (none: until cancelled). An email
 * with no account gets one, and Cognito emails it an invite with a temporary password, which the
 * app's sign-in asks to change; one invited before that never signed in is invited again; an
 * account already in use is made a tester as it is. The grant and its record (who, what, when) are
 * written together. Granting a tester again replaces its grant: a new end, or one cancelled given back.
 *
 * Where the environment's SES is in its sandbox (dev, until production access), it also starts the
 * verification of the tester's address there, without which no code reaches it (recipients.ts), and
 * says how that went (`addressApproval`): the grant stands whatever SES answers.
 */
export function createHandler(accounts: () => Accounts, options: TesterRouteOptions = {}) {
  const { now, directory, recipients, log } = testerDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    ownerRoute(
      accounts,
      async ({ event, caller }) => {
        const body = jsonBody(event);
        const email = emailOf(body?.email);
        const until = body?.endsAt;
        if (!email || (until !== undefined && until !== null && !isTime(until))) {
          return json(400, { error: "bad_request", message: 'The body is {"email": "<the tester\'s email>", "endsAt"?: "<an ISO 8601 time in UTC>"}' });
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
        const grant: TesterItem = { grantedBy: caller.userId, grantedAt: stamp, ...(endsAt ? { endsAt } : {}) };
        await accounts().grantTester(account.userId, grant, { at: stamp, actor: caller.userId, action: account.created ? "tester.invite" : "tester.grant", target: account.userId, endsAt: endsAt ?? "none", invited: account.invited });
        const approval = await recipients.approve(email).catch((err: unknown) => {
          log.error("tester address not sent for verification", { error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) });
          return "failed" as const;
        });
        log.info("tester granted", { created: account.created, invited: account.invited, ends: endsAt !== null, addressApproval: approval });
        // Invited: its first sign-in, with the emailed password, is still to come.
        return json(200, {
          tester: testerView({ ...grant, userId: account.userId }, { email, signedIn: !account.invited }, at),
          invited: account.invited,
          ...(approval === "not_needed" ? {} : { addressApproval: approval }),
        });
      },
      { now, log },
    ),
  );
}

export const handler = createHandler(accountsFromEnvironment);
