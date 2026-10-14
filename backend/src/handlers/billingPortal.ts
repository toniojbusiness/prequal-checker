import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { type BillingOptions, billingDeps, billingPages, billingRefusal, portalSettingsFor } from "../lib/billing.ts";
import { signedIn } from "../lib/caller.ts";
import { json, route } from "../lib/http.ts";

/**
 * POST /billing/portal (docs/api-contract.md): Stripe's customer portal for the account's
 * customer, where the app's Manage, Fix payment and Resubscribe buttons lead: the card, the
 * invoices, a move between the plans (none down to Starter while the account has more computers or
 * people than it allows), cancelling at the period's end and renewing a cancelled subscription.
 * Any signed-in account with a customer may open it, before the current terms are accepted, turned
 * off, or made a tester too, as the terms let anyone cancel.
 */
export function portalHandler(accounts: () => Accounts, options: BillingOptions = {}) {
  const deps = billingDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    signedIn(async ({ caller }) => {
      const table = accounts();
      const record = await table.record(caller.userId);
      const refusal = billingRefusal(record, caller, "portal", deps.now());
      if (refusal) return refusal;
      const customerId = record.account?.providerCustomerId;
      if (!customerId) return json(409, { error: "no_billing_account", message: "The account has never subscribed: POST /billing/checkout" });
      const { url } = await deps.provider().createPortal({ customerId, returnUrl: billingPages().done, settings: await portalSettingsFor(table, record) });
      deps.log.info("billing portal opened", { reason: "manage" });
      return json(200, { url });
    }),
    deps.log,
  );
}

export const handler = portalHandler(accountsFromEnvironment);
