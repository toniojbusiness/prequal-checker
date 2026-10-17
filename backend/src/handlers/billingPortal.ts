import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { type BillingOptions, billingDeps, billingPages, billingRefusal } from "../lib/billing.ts";
import { signedIn } from "../lib/caller.ts";
import { json, route } from "../lib/http.ts";

/**
 * POST /billing/portal (docs/api-contract.md): Stripe's customer portal for the account's
 * customer, where the app's Manage, Fix payment, Resubscribe and Update card buttons lead: the card
 * (Run's runs are charged on its default), the invoices, moving Pro between monthly and yearly,
 * cancelling Pro at the period's end and renewing it. A move between the plans is a checkout (POST
 * /billing/checkout), as Run has no subscription for the portal to move to.
 * Any signed-in account with a customer may open it, before the current terms are accepted, turned
 * off, or made a tester too, as the terms let anyone cancel.
 */
export function portalHandler(accounts: () => Accounts, options: BillingOptions = {}) {
  const deps = billingDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    signedIn(async ({ caller }) => {
      const record = await accounts().record(caller.userId);
      const refusal = billingRefusal(record, caller, "portal", deps.now());
      if (refusal) return refusal;
      const customerId = record.account?.providerCustomerId;
      if (!customerId) return json(409, { error: "no_billing_account", message: "The account has never subscribed: POST /billing/checkout" });
      const { url } = await deps.provider().createPortal({ customerId, returnUrl: billingPages().done });
      deps.log.info("billing portal opened", { reason: "manage" });
      return json(200, { url });
    }),
    deps.log,
  );
}

export const handler = portalHandler(accountsFromEnvironment);
