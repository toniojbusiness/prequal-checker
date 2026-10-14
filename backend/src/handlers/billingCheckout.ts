import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { type BillingOptions, billingDeps, billingPages, billingRefusal, portalSettingsFor } from "../lib/billing.ts";
import { signedIn } from "../lib/caller.ts";
import { json, jsonBody, route } from "../lib/http.ts";
import { isPlan, PLANS } from "../lib/plans.ts";

/**
 * POST /billing/checkout {plan} (docs/api-contract.md): where the app's Subscribe and Upgrade
 * buttons lead, opened in the browser. With no subscription of the account's still on, a Stripe
 * Checkout page for the plan's monthly price: for the account's own Stripe customer (made the first
 * time, with its verified email for receipts, and linked to the account), the account's user id as
 * its client_reference_id, so the webhook knows whose it is. With one on, never a second: the
 * customer portal, straight to confirming the move to `plan` where the subscription can move to it
 * (an upgrade, or a move down that the account's computers and people fit), else its home page.
 *
 * Nothing here changes what the account may do: only the webhook does, once Stripe says it is paid.
 */
export function checkoutHandler(accounts: () => Accounts, options: BillingOptions = {}) {
  const deps = billingDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    signedIn(async ({ event, caller }) => {
      const table = accounts();
      const record = await table.record(caller.userId);
      const refusal = billingRefusal(record, caller, "checkout", deps.now());
      if (refusal) return refusal;
      const plan = jsonBody(event)?.plan;
      if (!isPlan(plan)) return json(400, { error: "bad_request", message: `The body is {"plan": "${PLANS.join('" | "')}"}` });

      const provider = deps.provider();
      const pages = billingPages();
      let customerId = record.account?.providerCustomerId ?? null;
      if (!customerId) {
        const email = await deps.users().verifiedEmail(caller.username);
        const made = await provider.createCustomer({ userId: caller.userId, email });
        // Another request may have linked the account first: its customer is the one (the same, made with the same idempotency key).
        customerId = await deps.subscriptions().linkCustomer(caller.userId, made);
        if (!customerId) throw new Error("The account has no ACCOUNT item, though its terms were accepted");
        deps.log.info("payment customer linked", { made: made === customerId });
      }

      // Stripe's word on what the customer has, not the table's: a second subscription is never sold.
      const [live] = await provider.liveSubscriptions(customerId);
      if (live) {
        const settings = await portalSettingsFor(table, record);
        const canSwitch = (live.status === "active" || live.status === "trialing") && !live.cancelsAt && live.plan !== plan && (plan === "pro" || settings === "all-plans");
        const { url } = await provider.createPortal({ customerId, returnUrl: pages.done, settings, ...(canSwitch ? { switchTo: { subscription: live, plan } } : {}) });
        deps.log.info("billing portal opened", { reason: canSwitch ? "switch_plan" : "subscription_exists", plan });
        return json(200, { url, opens: "portal" });
      }
      const { url } = await provider.createCheckout({ userId: caller.userId, customerId, plan, successUrl: pages.success, cancelUrl: pages.cancel });
      deps.log.info("checkout opened", { plan });
      return json(200, { url, opens: "checkout" });
    }),
    deps.log,
  );
}

export const handler = checkoutHandler(accountsFromEnvironment);
