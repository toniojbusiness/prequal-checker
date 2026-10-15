import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { type BillingOptions, billingDeps, billingPages, billingRefusal, fitsPlan } from "../lib/billing.ts";
import { signedIn } from "../lib/caller.ts";
import { json, jsonBody, route } from "../lib/http.ts";
import { isPlan, PLANS } from "../lib/plans.ts";

/**
 * POST /billing/checkout {plan} (docs/api-contract.md): where the app's Subscribe and Switch
 * buttons lead, opened in the browser. With no subscription of the account's still on, a Stripe
 * Checkout page for the plan's price (Pro's monthly, or Run's per run): for the account's own
 * Stripe customer (made the first time, with its verified email for receipts, and linked to the
 * account), the account's user id as its client_reference_id, so the webhook knows whose it is.
 *
 * With one on, never a second alongside it: on `plan` already, or not paid up (its payment to fix
 * first), the customer portal; on the other plan and paid up, a move between the plans, which
 * Stripe's portal can't make to or from Run's price billed by use: a Checkout page for `plan` in
 * place of it (`replaces`), the old one ended by the webhook once the new one is paid for. A move
 * to a plan the account's computers or people don't fit is refused (409 plan_too_small): the terms
 * say computers over the plan's must be removed first, and Run's any number of people don't fit
 * Pro's 2.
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

      // Stripe's word on what the customer has, not the table's.
      const [live] = await provider.liveSubscriptions(customerId);
      if (live && (live.plan === plan || (live.status !== "active" && live.status !== "trialing"))) {
        const { url } = await provider.createPortal({ customerId, returnUrl: pages.done });
        deps.log.info("billing portal opened", { reason: "subscription_exists", plan });
        return json(200, { url, opens: "portal" });
      }
      if (live) {
        const fit = await fitsPlan(table, record, plan);
        if (!fit.fits) {
          deps.log.info("plan switch refused", { reason: "plan_too_small", plan });
          return json(409, { error: "plan_too_small", plan, maxDevices: fit.maxDevices, maxProfiles: fit.maxProfiles, devices: fit.devices, profiles: fit.profiles });
        }
      }
      const { url } = await provider.createCheckout({ userId: caller.userId, customerId, plan, ...(live ? { replaces: live.id } : {}), successUrl: pages.success, cancelUrl: pages.cancel });
      deps.log.info("checkout opened", { plan, switching: !!live });
      return json(200, { url, opens: "checkout" });
    }),
    deps.log,
  );
}

export const handler = checkoutHandler(accountsFromEnvironment);
