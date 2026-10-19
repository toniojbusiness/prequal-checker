import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment, type BusinessItem } from "../lib/accounts.ts";
import { businessRuns, businessView, noteOf, priceCentsOf } from "../lib/business.ts";
import { businessDeps, type BusinessRouteOptions, retire } from "../lib/businessRoutes.ts";
import { json, jsonBody, route, timestamp } from "../lib/http.ts";
import { audited, limitSettingsOf, limitsOfAccount } from "../lib/limits.ts";
import { stillOn } from "../lib/payments.ts";
import { RUN_PLAN } from "../lib/plans.ts";
import { grantState } from "../lib/roles.ts";
import { emailOf, ownerRoute } from "../lib/testers.ts";

/**
 * POST /admin/business {email, priceCents, note?, limits?} (docs/api-contract.md), the owner's alone:
 * invites the account of `email` to OneProfile Business (business.ts) at `priceCents` US cents a
 * month ($1 or more), with the owner's own note on who it is, and with `limits` its people and
 * computers (limits.ts; none given: as they are). An email with no account gets one, with a
 * temporary password and no email sent: the answer carries the password, once, for the owner to
 * hand on, as a tester's invite does. Stripe is given a monthly price of the account's own, which
 * its checkout is of; then the invitation, its limits and its record (who, what, when, the price;
 * never the password) are written together.
 *
 * Refused for the owner's own account (400 business_is_owner), a tester's while its grant runs (409
 * business_is_tester: end that first), one with a subscription on (409 business_has_subscription:
 * a Pro month paid for, which Business can't take the place of; Run, charged by the run, can be),
 * and one invited already whose access still runs (409 business_exists: change its price instead).
 */
export function createHandler(accounts: () => Accounts, options: BusinessRouteOptions = {}) {
  const { now, directory, provider, log } = businessDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    ownerRoute(
      accounts,
      async ({ event, caller }) => {
        const body = jsonBody(event);
        const email = emailOf(body?.email);
        const priceCents = priceCentsOf(body?.priceCents);
        const note = noteOf(body?.note);
        const limits = body?.limits === undefined ? undefined : limitSettingsOf(body.limits);
        if (!email || priceCents === null || note === undefined || limits === null) {
          return json(400, {
            error: "bad_request",
            message: 'The body is {"email": "<the account\'s email>", "priceCents": <the monthly price in US cents, 100 or more>, "note"?: "<up to 200 characters>", "limits"?: {"maxProfiles": <1 to 999> | null | "plan", "maxDevices": <1 to 999> | null | "plan"}}',
          });
        }

        let account;
        try {
          account = await directory.invite(email);
        } catch (err) {
          // An address Cognito won't take (it checks more than the shape here).
          if ((err as { name?: string }).name === "InvalidParameterException") return json(400, { error: "business_email_invalid", message: "That email can't be used for an account" });
          throw err;
        }
        if (account.userId === caller.userId) return json(400, { error: "business_is_owner", message: "That's the owner's own account" });

        const table = accounts();
        const at = now();
        const record = await table.record(account.userId);
        if (record.tester && grantState(record.tester, at) === "ACTIVE") return json(409, { error: "business_is_tester", message: "That account is a tester's: end its tester access first" });
        if (businessRuns(record.business, at)) return json(409, { error: "business_exists", message: "That account is invited to Business already: change its price instead" });
        if (record.subscription && record.subscription.plan !== RUN_PLAN && stillOn(record.subscription, at)) {
          return json(409, { error: "business_has_subscription", message: "That account has a subscription on: invite it once it ends" });
        }

        const priceId = await provider().createBusinessPrice({ userId: account.userId, amountCents: priceCents });
        const stamp = timestamp(at);
        const invited = account.temporaryPassword !== null;
        const invite: BusinessItem = { invitedBy: caller.userId, invitedAt: stamp, priceCents, priceId, ...(note ? { note } : {}) };
        const audit = { at: stamp, actor: caller.userId, action: "business.invite" as const, target: account.userId, priceCents, invited, ...(limits ? { maxProfiles: audited(limits.maxProfiles), maxDevices: audited(limits.maxDevices) } : {}) };
        if ((await table.inviteBusiness(account.userId, invite, audit, limits ? { settings: limits, at: stamp, by: caller.userId } : undefined)) === "conflict") {
          // Another invite of the account a moment ago: its price is the one, not this.
          await retire(provider(), priceId, log);
          return json(409, { error: "business_exists", message: "That account is invited to Business already: change its price instead" });
        }
        // The price of an invitation that ended, which this one takes the place of.
        if (record.business && record.business.priceId !== priceId) await retire(provider(), record.business.priceId, log);
        log.info("business invited", { created: account.created, invited, priceCents, ...(limits ? { maxProfiles: audited(limits.maxProfiles), maxDevices: audited(limits.maxDevices) } : {}) });
        return json(200, {
          business: businessView({ ...invite, userId: account.userId }, record.subscription, { email, signedIn: account.signedIn }, at, await limitsOfAccount(table, await table.record(account.userId), at)),
          invited,
          ...(account.temporaryPassword ? { temporaryPassword: account.temporaryPassword } : {}),
        });
      },
      { now, log },
    ),
  );
}

export const handler = createHandler(accountsFromEnvironment);
