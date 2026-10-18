import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { type BillingOptions, billingDeps, billingRefusal, intervalSwitchOf } from "../lib/billing.ts";
import { businessOpen } from "../lib/business.ts";
import { signedIn } from "../lib/caller.ts";
import { json, route } from "../lib/http.ts";

/**
 * GET /billing/switch (docs/api-contract.md): what the account's move between Pro monthly and Pro
 * yearly comes to if it is made now, for the app's Switch to yearly and Switch to monthly to say
 * before the customer confirms it in the portal (POST /billing/checkout opens that): the new price
 * for its first period, from now; the credit for the unused part of the period paid for; what is
 * charged at once; what is left as credit on the balance; and when it renews then. Stripe's
 * preview of the move's invoice, as the portal's settings make the move (stripeSetup.ts): nothing
 * is changed or charged here.
 *
 * Only for a Pro subscription on and renewing (409 no_switch otherwise: none, Run, Business, one
 * ending or with a payment to fix, which POST /billing/checkout sends to the portal's own page), and
 * refused as POST /billing/checkout refuses (billingRefusal), and to an account invited to
 * OneProfile Business (409 business_invited), offered Business alone.
 */
export function switchHandler(accounts: () => Accounts, options: BillingOptions = {}) {
  const deps = billingDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    signedIn(async ({ caller }) => {
      const record = await accounts().record(caller.userId);
      const now = deps.now();
      const refusal = billingRefusal(record, caller, "checkout", now);
      if (refusal) return refusal;
      if (businessOpen(record.business, now)) return json(409, { error: "business_invited", message: "This account is invited to OneProfile Business: its checkout is Business's" });
      const customerId = record.account?.providerCustomerId;
      const provider = deps.provider();
      // Stripe's word on Pro, not the table's, as the checkout reads it.
      const [live] = customerId ? await provider.liveSubscriptions(customerId) : [];
      const move = intervalSwitchOf(live);
      if (!customerId || !move) return json(409, { error: "no_switch", message: "The account has no Pro subscription on and renewing to move between monthly and yearly" });
      const quote = await provider.quoteIntervalSwitch({ customerId, ...move });
      deps.log.info("interval switch quoted", { interval: quote.interval, dueCents: quote.dueCents, creditCents: quote.creditCents });
      return json(200, quote);
    }),
    deps.log,
  );
}

export const handler = switchHandler(accountsFromEnvironment);
