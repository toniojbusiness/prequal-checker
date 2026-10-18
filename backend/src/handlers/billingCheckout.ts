import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { accountStatus } from "../lib/accountState.ts";
import { type BillingOptions, billingDeps, billingPages, billingRefusal, fitsPlan, intervalSwitchOf } from "../lib/billing.ts";
import { businessOpen } from "../lib/business.ts";
import { signedIn } from "../lib/caller.ts";
import { json, jsonBody, route } from "../lib/http.ts";
import { INTERVALS, isInterval } from "../lib/payments.ts";
import { BUSINESS_PLAN, isPlan, PLANS, RUN_PLAN } from "../lib/plans.ts";

/**
 * POST /billing/checkout {plan, interval} (docs/api-contract.md): where the app's Subscribe and
 * Switch buttons lead, opened in the browser. A Stripe Checkout page for the account's own Stripe
 * customer (made the first time, with its verified email for receipts, and linked to the account),
 * the account's user id as its client_reference_id, so the webhook knows whose it is: for Pro,
 * subscribing to its monthly or yearly price (`interval`, "month" where none is given); for Run, saving the card each run is charged on as it starts
 * (setup mode: nothing charged now, nothing recurring); for Business, subscribing to the account's
 * own monthly price, its invitation's.
 *
 * OneProfile Business is the owner's invitation's alone (business.ts): an account with none open
 * (never invited, or its access ended by the owner) can't check it out (403 business_not_invited),
 * whatever the app asks, and one invited is offered Business alone (409 business_invited for Pro or
 * Run), its checkout at the price agreed for it.
 *
 * Never a second plan alongside one on: on `plan` already (Stripe's Pro subscription, or the
 * table's Run), moving to Run already, or with Pro's payment to fix first, the customer portal. A
 * move from Pro to Run saves the card now, and Pro runs to the end of the month paid for, then Run
 * follows (the webhook sets it so); a move from Run to Pro is Pro's checkout, which once paid takes
 * Run's place. A move between Pro monthly and Pro yearly, its subscription on and renewing, is the
 * customer portal's confirmation of it (the portal's settings start a new period at once, charging
 * the yearly price less the month's unused part, or crediting the year's unused part to the charges
 * after: stripeSetup.ts), whose amounts GET /billing/switch says first (billingSwitch.ts).
 * A move to a plan the account's computers or people don't fit is refused (409
 * plan_too_small): the terms say computers over the plan's must be removed first, and Run's any
 * number of people don't fit Pro's 2.
 *
 * Nothing here changes what the account may do: only the webhook does, once Stripe says it is done.
 */
export function checkoutHandler(accounts: () => Accounts, options: BillingOptions = {}) {
  const deps = billingDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    signedIn(async ({ event, caller }) => {
      const table = accounts();
      const record = await table.record(caller.userId);
      const now = deps.now();
      const refusal = billingRefusal(record, caller, "checkout", now);
      if (refusal) return refusal;
      const body = jsonBody(event);
      const plan = body?.plan;
      const interval = body?.interval ?? "month";
      if (!isPlan(plan) || !isInterval(interval) || (interval !== "month" && plan !== "pro")) {
        return json(400, { error: "bad_request", message: `The body is {"plan": "${PLANS.join('" | "')}", "interval": "${INTERVALS.join('" | "')}"}, a yearly one Pro's alone` });
      }
      const invite = businessOpen(record.business, now) ? record.business : null;
      if (plan === BUSINESS_PLAN && !invite) {
        deps.log.warn("business checkout refused", { reason: "business_not_invited" });
        return json(403, { error: "business_not_invited", message: "OneProfile Business is by the owner's invitation alone" });
      }
      if (plan !== BUSINESS_PLAN && invite) return json(409, { error: "business_invited", message: "This account is invited to OneProfile Business: its checkout is Business's" });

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
      const portal = async (reason: string, switchTo?: { subscriptionId: string; itemId: string }) => {
        const { url } = await provider.createPortal({ customerId, returnUrl: pages.done, ...(switchTo ? { switchTo: { ...switchTo, interval } } : {}) });
        deps.log.info("billing portal opened", { reason, plan, interval });
        return json(200, { url, opens: "portal" });
      };

      // Stripe's word on Pro, not the table's; Run has no subscription, so the table's word on it.
      const [live] = await provider.liveSubscriptions(customerId);
      // Pro the other way, monthly or yearly: the portal's confirmation of the move, for a subscription on and renewing (one ending, or moving to Run, is renewed in the portal first).
      const move = intervalSwitchOf(live);
      if (plan === "pro" && move?.interval === interval) return portal("interval_switch", { subscriptionId: move.subscriptionId, itemId: move.itemId });
      const status = accountStatus({ ...record, owner: caller.owner }, now);
      const onRun = status.plan === RUN_PLAN && status.access.allowed;
      const movingToRun = status.subscription?.followedBy === RUN_PLAN;
      if (plan === RUN_PLAN ? onRun || movingToRun : !!live) return portal("subscription_exists");
      if (live && live.status !== "active" && live.status !== "trialing") return portal("subscription_exists");
      // Business takes any number of computers and people: from Run, its checkout once paid takes Run's place, as Pro's does.
      if ((live || onRun) && plan !== BUSINESS_PLAN) {
        const fit = await fitsPlan(table, record, plan);
        if (!fit.fits) {
          deps.log.info("plan switch refused", { reason: "plan_too_small", plan });
          return json(409, { error: "plan_too_small", plan, maxDevices: fit.maxDevices, maxProfiles: fit.maxProfiles, devices: fit.devices, profiles: fit.profiles });
        }
      }
      const { url } = await provider.createCheckout({ userId: caller.userId, customerId, plan, ...(plan === "pro" ? { interval } : {}), ...(invite ? { priceId: invite.priceId } : {}), successUrl: pages.success, cancelUrl: pages.cancel });
      deps.log.info("checkout opened", { plan, interval, switching: !!live || onRun });
      return json(200, { url, opens: "checkout" });
    }),
    deps.log,
  );
}

export const handler = checkoutHandler(accountsFromEnvironment);
