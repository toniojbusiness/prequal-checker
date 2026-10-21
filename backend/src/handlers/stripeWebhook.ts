import type { APIGatewayProxyEventV2 } from "aws-lambda";
import { type Accounts, accountsFromEnvironment, type BusinessItem } from "../lib/accounts.ts";
import { type BillingOptions, billingDeps, nextCharge } from "../lib/billing.ts";
import { settled } from "../lib/deviceRoutes.ts";
import { json, route, timestamp } from "../lib/http.ts";
import type { Log } from "../lib/log.ts";
import { BUSINESS_PLAN } from "../lib/plans.ts";
import { creditInvoice, referralPaid } from "../lib/referrals.ts";
import { discountedRenewal, KNOWN_STATUSES, type PaymentProvider, type ProviderSubscription, runItem, SignatureInvalid, subscriptionItemFor, WEBHOOK_EVENTS, type WebhookEvent } from "../lib/payments.ts";
import type { HandledEvent, Subscriptions } from "../lib/subscriptions.ts";

/**
 * POST /webhooks/stripe (docs/api-contract.md), open to the internet as Stripe calls it: the only
 * writer of an account's SUBSCRIPTION item. Every request's Stripe-Signature is checked over its
 * exact bytes (as API Gateway passes them, base64 or not) with the endpoint's signing secret,
 * within 5 minutes of its time, or it is refused (400 signature_invalid) and nothing else is read.
 *
 * For each event it acts on (WEBHOOK_EVENTS), the subscription or Checkout session is read again
 * from Stripe's API, so what is written is what Stripe says now, whatever the event's body said or
 * the order events came in; then written with the event's id (access pattern 7: an event seen
 * before changes nothing), on condition that the item is still as read. An event older than the
 * item's last is only recorded. The account is the one the customer is linked to (GSI1, access
 * pattern 6), or for one linked to none, the user id the checkout carried (its client_reference_id,
 * the subscription's metadata).
 *
 * A subscription with a discount on its next renewal (a promo code's, or a coupon the owner put on
 * it) is written with it, and with what that renewal charges, from Stripe's preview of its invoice,
 * so the Account card can say so; a preview that fails leaves the charge out, and the rest is
 * written still. A discount's own events (put on, changed, taken off, ended) read it again too.
 *
 * A Checkout session that saved a card for OneProfile Run (setup mode) makes the card the
 * customer's default, which every run is charged on; with no subscription on, the account is on
 * Run from then; with Pro on, Pro is set to end at its period's end, nothing prorated or refunded,
 * and followed by Run then (moveToRunAtPeriodEnd), which that subscription's own events write
 * (subscriptionItemFor). A Pro renewed after such a move has the move taken off. A run's own
 * on-session payment (payment mode) is POST /runs's to read, so its events change nothing here.
 *
 * A Business subscription is written only for an account the owner invited to Business, whose own
 * price it is on (its metadata names the account, business.ts): any other is recorded, its event
 * logged as an error, and written nowhere, whoever made it. One the owner ended at its period's end
 * that the customer renews in the portal is set to end then again (keepEnding).
 *
 * A never-billed account (accountState.ts: the owner's, which can't check out, or a running
 * tester's, say a customer the owner made one) has its subscription written as Stripe says too: its
 * OWNER or TESTER state wins over it, so no payment counts against it while it lasts, and once a
 * tester's grant ends, the subscription stands as it truly is rather than as it was when the grant began.
 *
 * Referral credits (referrals.ts): a subscription's invoice drafted (`invoice.created`, a renewal's,
 * which Stripe finalizes an hour on) is given the account's credits, on its Stripe customer's
 * balance (creditInvoice); and an invoice paid with money is a payment kept, so an account that
 * entered a friend's code credits the friend (referralPaid). Both are read again from Stripe, and
 * happen once however many times the event comes; a failure answers 500, so Stripe sends it again.
 */
export function webhookHandler(accounts: () => Accounts, options: BillingOptions = {}) {
  const deps = billingDeps(options);
  const ok = () => json(200, { received: true });
  // Stripe calls it, not the app: no app version to refuse (route's `minimum` null).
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
    if (!(WEBHOOK_EVENTS as readonly string[]).includes(received.type) || received.mode === "payment") {
      deps.log.info("webhook event ignored", { ...about, ...(received.mode ? { mode: received.mode } : {}) });
      return ok();
    }
    if ((received.type === "invoice.created" || received.type === "invoice.paid") && received.invoiceId) await invoiceRewards(accounts, deps, received.type, received.invoiceId, about);
    // A draft's subscription is the same as before: nothing more of it to write.
    if (received.type === "invoice.created") return ok();
    const subscriptions = deps.subscriptions();
    if (await subscriptions.handled(received.id)) {
      deps.log.info("webhook event seen before", about);
      // Its subscription's move to Run, should taking it off have failed the first time.
      const subscription = received.subscriptionId ? await deps.provider().subscription(received.subscriptionId) : null;
      if (subscription) await dropStaleMove(deps.provider(), subscription, deps.log, about);
      return ok();
    }
    const handled = { id: received.id, created: received.created, receivedAt: timestamp(deps.now()) };
    if (received.mode === "setup" && received.sessionId) {
      await runCardSaved(accounts, deps, subscriptions, received, handled, about);
      return ok();
    }

    const subscription = received.subscriptionId ? await deps.provider().subscription(received.subscriptionId) : null;
    const userId = subscription ? await accountFor(accounts, subscriptions, subscription.customerId, received.userId ?? subscription.userId) : null;
    if (!subscription || !userId) {
      await subscriptions.record(handled, null);
      deps.log.warn("webhook event for no account's subscription", { ...about, subscription: !!subscription });
      return ok();
    }
    const invite = subscription.plan === BUSINESS_PLAN ? await accounts().business(userId) : null;
    if (subscription.plan === BUSINESS_PLAN && (subscription.priceAccount !== userId || !invite)) {
      await subscriptions.record(handled, null);
      deps.log.error("business subscription not invited", { ...about, priceForAccount: subscription.priceAccount === userId });
      return ok();
    }

    const nextChargeCents = discountedRenewal(subscription) ? await nextCharge(deps.provider(), subscription, deps.log, about) : null;
    const outcome = await settled(async () => {
      const previous = await subscriptions.subscription(userId);
      // Out of order: a later event was written already, from what Stripe said then or later.
      if (previous?.lastEventAt && received.created < previous.lastEventAt) {
        const recorded = await subscriptions.record(handled, null);
        return recorded === "conflict" ? "conflict" : { outcome: recorded === "duplicate" ? "duplicate" : "older", status: previous.status };
      }
      const item = subscriptionItemFor(subscription, previous, received.created, deps.now(), nextChargeCents);
      // Nothing to write is a rule's answer for a known status (one ended that another, still on, replaced); only an unknown status is an error.
      if (!item && !KNOWN_STATUSES.has(subscription.status)) deps.log.error("subscription status unknown", { ...about, status: subscription.status });
      const recorded = await subscriptions.record(handled, item ? { userId, item, seen: previous } : null);
      return recorded === "conflict" ? "conflict" : { outcome: recorded === "duplicate" ? "duplicate" : item ? "written" : "unchanged", status: item?.status ?? previous?.status ?? null, plan: item?.plan ?? null };
    });
    deps.log.info("webhook event handled", { ...about, outcome: outcome.outcome, status: outcome.status, stripeStatus: subscription.status, plan: outcome.plan ?? subscription.plan });
    await dropStaleMove(deps.provider(), subscription, deps.log, about);
    if (invite) await keepEnding(deps.provider(), subscription, invite, deps.log, about);
    return ok();
  }, deps.log, null);
}

/**
 * A card saved for OneProfile Run (a setup-mode Checkout session, complete): the customer's default
 * card from now, which each run is charged on; then, with a subscription of the customer's on
 * (Pro), that set to end at its period's end and be followed by Run; with none, Run's
 * SUBSCRIPTION item written now (as of this event, or the item's last, whichever is later).
 */
async function runCardSaved(accounts: () => Accounts, deps: ReturnType<typeof billingDeps>, subscriptions: Subscriptions, received: WebhookEvent, handled: HandledEvent, about: Record<string, string>): Promise<void> {
  const provider = deps.provider();
  const session = await provider.runCardSession(received.sessionId ?? "");
  const userId = session?.customerId ? await accountFor(accounts, subscriptions, session.customerId, received.userId ?? session.userId) : null;
  if (!session?.saved || !session.customerId || !session.paymentMethodId || !userId) {
    await subscriptions.record(handled, null);
    deps.log.warn("run card not saved", { ...about, session: !!session, saved: session?.saved ?? false, account: !!userId });
    return;
  }
  await provider.useCardForRuns(session.customerId, session.paymentMethodId);
  const live = await provider.liveSubscriptions(session.customerId);
  if (live.length) {
    // Pro's paid month runs on, then Run: the subscription's own events say so.
    for (const subscription of live) await provider.moveToRunAtPeriodEnd(subscription.id);
    await subscriptions.record(handled, null);
    deps.log.info("webhook event handled", { ...about, outcome: "run_at_period_end", plan: "run", subscriptions: live.length });
    return;
  }
  const outcome = await settled(async () => {
    const previous = await subscriptions.subscription(userId);
    const at = previous?.lastEventAt && previous.lastEventAt > received.created ? previous.lastEventAt : received.created;
    const recorded = await subscriptions.record(handled, { userId, item: runItem(at), seen: previous });
    return recorded === "conflict" ? "conflict" : recorded === "duplicate" ? "duplicate" : "written";
  });
  deps.log.info("webhook event handled", { ...about, outcome, status: "ACTIVE", plan: "run" });
}

/**
 * An invoice's rewards, from the invoice as Stripe has it now: drafted, the account's credits put
 * on it; paid with money, the referral it came by credited.
 */
async function invoiceRewards(accounts: () => Accounts, deps: ReturnType<typeof billingDeps>, type: string, invoiceId: string, about: Record<string, string>): Promise<void> {
  const invoice = await deps.provider().invoice(invoiceId);
  const userId = invoice?.customerId ? await deps.subscriptions().accountOfCustomer(invoice.customerId) : null;
  if (!invoice || !userId) return;
  if (type === "invoice.created") {
    const cents = await creditInvoice({ rewards: deps.rewards(), provider: deps.provider(), now: deps.now, log: deps.log }, userId, invoice);
    if (cents) deps.log.info("invoice given credits", { ...about, cents });
    return;
  }
  if (invoice.amountPaidCents <= 0) return;
  const outcome = await referralPaid({ accounts: accounts(), rewards: deps.rewards(), provider: deps.provider(), now: deps.now, log: deps.log }, userId);
  if (outcome !== "none") deps.log.info("invoice paid by a referral", { ...about, outcome });
}

/** Takes the move to Run off a subscription renewed since it was asked for (on, set to end no more): it would otherwise follow a later cancelling. */
async function dropStaleMove(provider: PaymentProvider, subscription: ProviderSubscription, log: Log, about: Record<string, string>): Promise<void> {
  if (!subscription.runFrom || subscription.cancelsAt || (subscription.status !== "active" && subscription.status !== "trialing")) return;
  await provider.dropRunMove(subscription.id);
  log.info("move to run dropped", about);
}

/**
 * A Business subscription renewed in the customer portal after the owner ended its access at its
 * period's end (BusinessItem.endedAt): set to end then again, as its access does, so it bills no
 * month it gives nothing for.
 */
async function keepEnding(provider: PaymentProvider, subscription: ProviderSubscription, invite: Pick<BusinessItem, "endedAt">, log: Log, about: Record<string, string>): Promise<void> {
  if (!invite.endedAt || subscription.cancelsAt || (subscription.status !== "active" && subscription.status !== "trialing" && subscription.status !== "past_due")) return;
  await provider.endSubscription(subscription.id, "period_end");
  log.info("business renewal ended again", about);
}

/** The account the customer's is: the one linked to it (GSI1), or else, linking it now, the one the checkout said (`claimed`). Null for none. */
async function accountFor(accounts: () => Accounts, subscriptions: Subscriptions, customerId: string, claimed: string | null): Promise<string | null> {
  const linked = await subscriptions.accountOfCustomer(customerId);
  if (linked) return linked;
  // A deleted account (its mark, accountData.ts) is no account: its subscription's last events change nothing.
  const account = claimed ? await accounts().account(claimed) : null;
  if (!claimed || !account || account.deletedAt) return null;
  // An account linked to another customer already keeps it: a subscription made for it by hand, elsewhere, isn't its.
  return (await subscriptions.linkCustomer(claimed, customerId)) === customerId ? claimed : null;
}

export const handler = webhookHandler(accountsFromEnvironment);
