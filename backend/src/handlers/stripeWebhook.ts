import type { APIGatewayProxyEventV2 } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { type BillingOptions, billingDeps } from "../lib/billing.ts";
import { settled } from "../lib/deviceRoutes.ts";
import { json, route, timestamp } from "../lib/http.ts";
import type { Log } from "../lib/log.ts";
import { KNOWN_STATUSES, LIVE_STATUSES, type PaymentProvider, type ProviderSubscription, SignatureInvalid, subscriptionItemFor, WEBHOOK_EVENTS, type WebhookEvent } from "../lib/payments.ts";
import type { Subscriptions } from "../lib/subscriptions.ts";

/**
 * POST /webhooks/stripe (docs/api-contract.md), open to the internet as Stripe calls it: the only
 * writer of an account's SUBSCRIPTION item. Every request's Stripe-Signature is checked over its
 * exact bytes (as API Gateway passes them, base64 or not) with the endpoint's signing secret,
 * within 5 minutes of its time, or it is refused (400 signature_invalid) and nothing else is read.
 *
 * For each event it acts on (WEBHOOK_EVENTS), the subscription is read again from Stripe's API, so
 * what is written is what Stripe says now, whatever the event's body said or the order events came
 * in; then written with the event's id (access pattern 7: an event seen before changes nothing), on
 * condition that the item is still as read. An event older than the item's last is only recorded.
 * The account is the one the customer is linked to (GSI1, access pattern 6), or for one linked to
 * none, the user id the checkout carried (its client_reference_id, the subscription's metadata).
 *
 * A subscription bought in place of another (a move between the plans: its metadata's `replaces`,
 * POST /billing/checkout) ends the other once it is paid for, after it is written, so the other's
 * ending, a later event, changes nothing (subscriptionItemFor: a subscription still on isn't
 * replaced by one ended). Should ending it fail, the event is answered 500 and Stripe's retry ends
 * it, though the event itself was handled.
 *
 * A never-billed account (accountState.ts: the owner's, which can't check out, or a running
 * tester's, say a customer the owner made one) has its subscription written as Stripe says too: its
 * OWNER or TESTER state wins over it, so no payment counts against it while it lasts, and once a
 * tester's grant ends, the subscription stands as it truly is rather than as it was when the grant began.
 */
export function webhookHandler(accounts: () => Accounts, options: BillingOptions = {}) {
  const deps = billingDeps(options);
  const ok = () => json(200, { received: true });
  return route<APIGatewayProxyEventV2>(async (event) => {
    const body = Buffer.from(event.body ?? "", event.isBase64Encoded ? "base64" : "utf8");
    let received: WebhookEvent;
    try {
      received = await deps.provider().verifyWebhook(body, event.headers?.["stripe-signature"]);
    } catch (err) {
      if (!(err instanceof SignatureInvalid)) throw err;
      deps.log.warn("webhook refused", { reason: err.message });
      return json(400, { error: "signature_invalid" });
    }
    const about = { type: received.type, eventId: received.id };
    if (!(WEBHOOK_EVENTS as readonly string[]).includes(received.type)) {
      deps.log.info("webhook event ignored", about);
      return ok();
    }
    const subscriptions = deps.subscriptions();
    if (await subscriptions.handled(received.id)) {
      deps.log.info("webhook event seen before", about);
      // Its subscription's predecessor, should ending it have failed the first time.
      const subscription = received.subscriptionId ? await deps.provider().subscription(received.subscriptionId) : null;
      if (subscription) await endReplaced(deps.provider(), subscription, deps.log, about);
      return ok();
    }
    const handled = { id: received.id, created: received.created, receivedAt: timestamp(deps.now()) };
    const subscription = received.subscriptionId ? await deps.provider().subscription(received.subscriptionId) : null;
    const userId = subscription ? await accountFor(accounts, subscriptions, received, subscription) : null;
    if (!subscription || !userId) {
      await subscriptions.record(handled, null);
      deps.log.warn("webhook event for no account's subscription", { ...about, subscription: !!subscription });
      return ok();
    }

    const outcome = await settled(async () => {
      const previous = await subscriptions.subscription(userId);
      // Out of order: a later event was written already, from what Stripe said then or later.
      if (previous?.lastEventAt && received.created < previous.lastEventAt) {
        const recorded = await subscriptions.record(handled, null);
        return recorded === "conflict" ? "conflict" : { outcome: recorded === "duplicate" ? "duplicate" : "older", status: previous.status };
      }
      const item = subscriptionItemFor(subscription, previous, received.created, deps.now());
      // Nothing to write is a rule's answer for a known status (one ended that another, still on, replaced); only an unknown status is an error.
      if (!item && !KNOWN_STATUSES.has(subscription.status)) deps.log.error("subscription status unknown", { ...about, status: subscription.status });
      const recorded = await subscriptions.record(handled, item ? { userId, item, seen: previous } : null);
      return recorded === "conflict" ? "conflict" : { outcome: recorded === "duplicate" ? "duplicate" : item ? "written" : "unchanged", status: item?.status ?? previous?.status ?? null };
    });
    deps.log.info("webhook event handled", { ...about, outcome: outcome.outcome, status: outcome.status, stripeStatus: subscription.status, plan: subscription.plan });
    await endReplaced(deps.provider(), subscription, deps.log, about);
    return ok();
  }, deps.log);
}

/** Ends the subscription `subscription` was bought in place of, once it is paid for (active), if that one is still the same customer's and on. */
async function endReplaced(provider: PaymentProvider, subscription: ProviderSubscription, log: Log, about: Record<string, unknown>): Promise<void> {
  const replaced = subscription.replaces;
  if (!replaced || replaced === subscription.id || (subscription.status !== "active" && subscription.status !== "trialing")) return;
  const old = await provider.subscription(replaced);
  if (!old || old.customerId !== subscription.customerId || !LIVE_STATUSES.has(old.status)) return;
  await provider.endSubscription(old.id);
  log.info("replaced subscription ended", { ...about, plan: old.plan, newPlan: subscription.plan });
}

/** The account `subscription` is for: its customer's (GSI1), or else, linking it now, the one the checkout said. Null for none. */
async function accountFor(accounts: () => Accounts, subscriptions: Subscriptions, received: WebhookEvent, subscription: ProviderSubscription): Promise<string | null> {
  const linked = await subscriptions.accountOfCustomer(subscription.customerId);
  if (linked) return linked;
  const claimed = received.userId ?? subscription.userId;
  if (!claimed || !(await accounts().account(claimed))) return null;
  // An account linked to another customer already keeps it: a subscription made for it by hand, elsewhere, isn't its.
  return (await subscriptions.linkCustomer(claimed, subscription.customerId)) === subscription.customerId ? claimed : null;
}

export const handler = webhookHandler(accountsFromEnvironment);
