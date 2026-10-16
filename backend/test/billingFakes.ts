import type { SubscriptionItem, UsageItem } from "../src/lib/accounts.ts";
import { type PaymentProvider, type ProviderSubscription, type RunCardSession, type RunConfirmation, type RunPayment, SignatureInvalid, type WebhookEvent } from "../src/lib/payments.ts";
import { type CoverItem, expiresAfter, OPEN_RUNS, type OpenRun, type RunItem, type Runs, type Transition } from "../src/lib/runs.ts";
import { customerIndexKey, type Subscriptions } from "../src/lib/subscriptions.ts";
import type { memoryAccounts } from "./accounts.ts";

/**
 * The table's subscriptions in memory, over the same items as memoryAccounts (so GET /me reads what
 * the webhook wrote), checking the conditions tableSubscriptions gives DynamoDB.
 */
export function memorySubscriptions(memory: ReturnType<typeof memoryAccounts>) {
  const { item, put, keys } = memory;
  const before: { record?: () => void } = {};
  const subscriptions: Subscriptions = {
    async accountOfCustomer(customerId) {
      const found = keys()
        .map((key) => key.split("|") as [string, string])
        .filter(([pk, sk]) => item(pk, sk)?.GSI1PK === customerIndexKey(customerId));
      if (found.length > 1) throw new Error("linked to more than one account");
      return found[0]?.[0].slice("USER#".length) ?? null;
    },
    async linkCustomer(userId, customerId) {
      const account = item(`USER#${userId}`, "ACCOUNT");
      if (!account) return null;
      if (account.providerCustomerId && account.providerCustomerId !== customerId) return account.providerCustomerId as string;
      put(`USER#${userId}`, "ACCOUNT", { providerCustomerId: customerId, GSI1PK: customerIndexKey(customerId), GSI1SK: `USER#${userId}` });
      return customerId;
    },
    async subscription(userId) {
      const found = item(`USER#${userId}`, "SUBSCRIPTION");
      return found ? (structuredClone(found) as unknown as SubscriptionItem) : null;
    },
    async handled(eventId) {
      return !!item(`WEBHOOK#stripe#${eventId}`, "EVENT");
    },
    async record(event, change) {
      before.record?.();
      if (item(`WEBHOOK#stripe#${event.id}`, "EVENT")) return "duplicate";
      if (change) {
        const current = item(`USER#${change.userId}`, "SUBSCRIPTION") as SubscriptionItem | undefined;
        const asRead = change.seen === null ? !current : !!current && current.lastEventAt === change.seen.lastEventAt;
        if (!asRead) return "conflict";
        memory.remove(`USER#${change.userId}`, "SUBSCRIPTION");
        put(`USER#${change.userId}`, "SUBSCRIPTION", { ...change.item });
      }
      put(`WEBHOOK#stripe#${event.id}`, "EVENT", { created: event.created, receivedAt: event.receivedAt });
      return "recorded";
    },
  };
  return { subscriptions, before };
}

/** A card's behavior in the fake, as Stripe's test cards behave off-session: paid, declined (insufficient funds), or its bank asking the customer to confirm each payment. */
export type FakeCard = "pays" | "declines" | "authenticates";

/**
 * A payment provider in memory: its customers, subscriptions, saved cards, run payments, refunds
 * and pages, what each call was asked, and the events it signs.
 */
export function fakeProvider() {
  const calls: Array<{ call: string; [field: string]: unknown }> = [];
  const customers = new Map<string, { userId: string; email: string | null; card?: string }>();
  const subscriptions = new Map<string, ProviderSubscription>();
  /** The cards by payment method id, and how each behaves. */
  const cards = new Map<string, FakeCard>();
  /** The run payments, by id: their run, amount, card and how each stands. */
  const payments = new Map<string, { runId: string; userId: string; customerId: string; amountCents: number; card: string; status: string; declined?: { code: string; message: string } }>();
  /** The refunds made, by payment: as Stripe refunds a payment once. */
  const refunds = new Map<string, { id: string; reason: string }>();
  /** The setup pages (Run's card) and run confirmation pages, by session id. */
  const setups = new Map<string, RunCardSession>();
  const confirmations = new Map<string, RunConfirmation & { runId: string; card?: string }>();
  /** The prices made for Business accounts, by id: whose, how much, and whether still active (the account's lookup key is on its newest). */
  const prices = new Map<string, { userId: string; amountCents: number; active: boolean }>();
  /** Makes the next calls of `call` fail, as Stripe not answering would. */
  const failing = new Set<string>();
  const fail = (call: string) => {
    if (failing.has(call)) throw new Error(`Stripe didn't answer ${call}`);
  };
  let made = 0;
  const statusOf = (id: string): RunPayment => {
    const payment = payments.get(id);
    if (!payment) throw new Error(`No such payment ${id}`);
    if (payment.status === "succeeded") return { status: "succeeded" };
    if (payment.status === "canceled") return { status: "canceled" };
    if (payment.status === "requires_action") return { status: "needs_authentication" };
    if (payment.status === "declined") return { status: "declined", ...payment.declined! };
    return { status: "pending" };
  };
  const provider: PaymentProvider = {
    async createCustomer(account) {
      const existing = [...customers.entries()].find(([, value]) => value.userId === account.userId);
      calls.push({ call: "createCustomer", ...account });
      if (existing) return existing[0];
      const id = `cus_${customers.size + 1}`;
      customers.set(id, account);
      return id;
    },
    async liveSubscriptions(customerId) {
      calls.push({ call: "liveSubscriptions", customerId });
      return [...subscriptions.values()].filter((s) => s.customerId === customerId && ["active", "trialing", "past_due", "unpaid"].includes(s.status)).reverse();
    },
    async createCheckout(request) {
      calls.push({ call: "createCheckout", ...request });
      return { url: `https://checkout.stripe.com/c/pay/cs_test_${request.plan}` };
    },
    async createBusinessPrice({ userId, amountCents }) {
      calls.push({ call: "createBusinessPrice", userId, amountCents });
      fail("createBusinessPrice");
      const id = `price_business_${++made}`;
      prices.set(id, { userId, amountCents, active: true });
      return id;
    },
    async archivePrice(priceId) {
      calls.push({ call: "archivePrice", priceId });
      fail("archivePrice");
      const price = prices.get(priceId);
      if (price) price.active = false;
    },
    async changeSubscriptionPrice(id, priceId) {
      calls.push({ call: "changeSubscriptionPrice", id, priceId });
      fail("changeSubscriptionPrice");
      const found = subscriptions.get(id);
      if (!found) throw new Error(`No such subscription ${id}`);
      subscriptions.set(id, { ...found, priceAccount: prices.get(priceId)?.userId ?? null });
    },
    async endSubscription(id, when) {
      calls.push({ call: "endSubscription", id, when });
      fail("endSubscription");
      const found = subscriptions.get(id);
      if (!found) throw new Error(`No such subscription ${id}`);
      if (when === "now") {
        const endedAt = "2026-10-14T12:00:00Z";
        subscriptions.set(id, { ...found, status: "canceled", endedAt });
        return { endsAt: endedAt };
      }
      subscriptions.set(id, { ...found, cancelsAt: found.currentPeriodEnd });
      return { endsAt: found.currentPeriodEnd! };
    },
    async createPortal(request) {
      calls.push({ call: "createPortal", ...request });
      return { url: "https://billing.stripe.com/p/session/test_1" };
    },
    async verifyWebhook(body, signature) {
      const found = signature ? signed.get(signature) : undefined;
      if (!found || found.body !== body.toString("utf8")) throw new SignatureInvalid("No signatures found matching the expected signature for payload");
      return found.event;
    },
    async subscription(id) {
      calls.push({ call: "subscription", id });
      return subscriptions.get(id) ?? null;
    },
    async runCardSession(id) {
      calls.push({ call: "runCardSession", id });
      return setups.get(id) ?? null;
    },
    async useCardForRuns(customerId, paymentMethodId) {
      calls.push({ call: "useCardForRuns", customerId, paymentMethodId });
      const customer = customers.get(customerId);
      if (customer) customer.card = paymentMethodId;
    },
    async moveToRunAtPeriodEnd(id) {
      calls.push({ call: "moveToRunAtPeriodEnd", id });
      fail("moveToRunAtPeriodEnd");
      const found = subscriptions.get(id);
      if (found) subscriptions.set(id, { ...found, cancelsAt: found.cancelsAt ?? found.currentPeriodEnd, runFrom: found.cancelsAt ?? found.currentPeriodEnd });
    },
    async dropRunMove(id) {
      calls.push({ call: "dropRunMove", id });
      const found = subscriptions.get(id);
      if (found) subscriptions.set(id, { ...found, runFrom: null });
    },
    async prepareRunPayment({ userId, customerId, runId, amountCents }) {
      calls.push({ call: "prepareRunPayment", userId, customerId, runId, amountCents });
      fail("prepareRunPayment");
      const card = customers.get(customerId)?.card;
      if (!card) return "no_card";
      // The same payment for the same run, as an idempotency key gives.
      const existing = [...payments.entries()].find(([, payment]) => payment.runId === runId && payment.userId === userId);
      if (existing) return { paymentIntentId: existing[0] };
      const id = `pi_${++made}`;
      payments.set(id, { runId, userId, customerId, amountCents, card, status: "requires_confirmation" });
      return { paymentIntentId: id };
    },
    async confirmRunPayment(paymentIntentId) {
      calls.push({ call: "confirmRunPayment", paymentIntentId });
      fail("confirmRunPayment");
      const payment = payments.get(paymentIntentId);
      if (payment?.status === "requires_confirmation") {
        const behaves = cards.get(payment.card) ?? "pays";
        if (behaves === "pays") payment.status = "succeeded";
        else if (behaves === "declines") Object.assign(payment, { status: "declined", declined: { code: "insufficient_funds", message: "Your card has insufficient funds." } });
        else payment.status = "requires_action";
      }
      return statusOf(paymentIntentId);
    },
    async runPayment(paymentIntentId) {
      calls.push({ call: "runPayment", paymentIntentId });
      return statusOf(paymentIntentId);
    },
    async cancelRunPayment(paymentIntentId) {
      calls.push({ call: "cancelRunPayment", paymentIntentId });
      const payment = payments.get(paymentIntentId);
      if (payment && payment.status !== "succeeded") payment.status = "canceled";
    },
    async createRunConfirmation({ userId, customerId, runId, amountCents, expiresAt }) {
      calls.push({ call: "createRunConfirmation", userId, customerId, runId, amountCents, expiresAt });
      const existing = [...confirmations.values()].find((page) => page.runId === runId);
      if (existing) return existing;
      const page = { sessionId: `cs_run_${++made}`, url: `https://checkout.stripe.com/c/pay/cs_run_${made}`, status: "open" as const, paymentIntentId: null, paymentMethodId: null, runId };
      confirmations.set(page.sessionId, page);
      return page;
    },
    async runConfirmation(sessionId) {
      calls.push({ call: "runConfirmation", sessionId });
      return confirmations.get(sessionId) ?? null;
    },
    async expireRunConfirmation(sessionId) {
      calls.push({ call: "expireRunConfirmation", sessionId });
      const page = confirmations.get(sessionId);
      if (page?.status === "open") page.status = "expired";
    },
    async refundRunPayment({ paymentIntentId, runId, reason }) {
      calls.push({ call: "refundRunPayment", paymentIntentId, runId, reason });
      fail("refundRunPayment");
      if (payments.get(paymentIntentId)?.status !== "succeeded") throw new Error(`Payment ${paymentIntentId} wasn't paid`);
      const refund = refunds.get(paymentIntentId) ?? { id: `re_${++made}`, reason };
      refunds.set(paymentIntentId, refund);
      return { refundId: refund.id };
    },
  };
  /** The events whose "signature" is good: by the signature header that carries them. */
  const signed = new Map<string, { body: string; event: WebhookEvent }>();
  let n = 0;
  return {
    provider,
    calls,
    customers,
    subscriptions,
    cards,
    payments,
    refunds,
    setups,
    confirmations,
    prices,
    failing,
    /** Saves a card on the customer as its default, behaving as `behaves`. */
    card(customerId: string, behaves: FakeCard = "pays", id = `pm_${behaves}_${++made}`) {
      cards.set(id, behaves);
      const customer = customers.get(customerId) ?? { userId: "", email: null };
      customers.set(customerId, { ...customer, card: id });
      return id;
    },
    /** The customer pays the run's confirmation page with a card of `behaves`, as on Stripe's page. */
    confirm(sessionId: string, behaves: FakeCard = "pays") {
      const page = confirmations.get(sessionId);
      if (!page) throw new Error(`No such page ${sessionId}`);
      const card = `pm_confirmed_${++made}`;
      cards.set(card, behaves);
      const id = `pi_${++made}`;
      const first = [...payments.values()].find((payment) => payment.runId === page.runId)!;
      payments.set(id, { ...first, card, status: "succeeded" });
      Object.assign(page, { status: "complete", paymentIntentId: id, paymentMethodId: card });
      return id;
    },
    /** The runs charged and kept: payments succeeded and not refunded. */
    kept() {
      return [...payments.entries()].filter(([id, payment]) => payment.status === "succeeded" && !refunds.has(id)).map(([, payment]) => payment);
    },
    /** A webhook delivery of `event` with a good signature: its body and headers, as Stripe sends them. */
    deliver(event: Partial<WebhookEvent> & Pick<WebhookEvent, "type">, options: { base64?: boolean } = {}) {
      const full: WebhookEvent = { id: `evt_${++n}`, created: "2026-10-14T12:00:00Z", subscriptionId: null, customerId: null, userId: null, ...event };
      const body = JSON.stringify({ id: full.id, type: full.type });
      const signature = `t=1,v1=${full.id}`;
      signed.set(signature, { body, event: full });
      return { body: options.base64 ? Buffer.from(body).toString("base64") : body, isBase64Encoded: options.base64 === true, headers: { "stripe-signature": signature, "content-type": "application/json; charset=utf-8" }, event: full };
    },
  };
}

/**
 * The table's runs in memory, over the same items as memoryAccounts (so GET /me reads the USAGE a
 * run counted), checking the conditions tableRuns gives DynamoDB. `before.move` runs before a
 * transition's conditions are checked, for a test to make it lose a race.
 */
export function memoryRuns(memory: ReturnType<typeof memoryAccounts>) {
  const { item, put, keys } = memory;
  const before: { move?: (transition: Transition) => void } = {};
  const runs: Runs = {
    async run(userId, runId) {
      const found = item(`RUNS#${userId}`, `RUN#${runId}`);
      return found ? (structuredClone(found) as unknown as RunItem) : null;
    },
    async covering(userId, since) {
      return keys()
        .filter((key) => key.startsWith(`RUNS#${userId}|COVER#`) && key.slice(`RUNS#${userId}|`.length) >= `COVER#${since}`)
        .sort()
        .map((key) => structuredClone(item(...(key.split("|") as [string, string]))) as unknown as CoverItem);
    },
    async usage(userId) {
      const found = item(`USER#${userId}`, "USAGE");
      return found ? (structuredClone(found) as unknown as UsageItem) : null;
    },
    async start(userId, run, open) {
      if (item(`RUNS#${userId}`, `RUN#${run.runId}`)) return "conflict";
      put(`RUNS#${userId}`, `RUN#${run.runId}`, { ...run });
      if (open) put(OPEN_RUNS, `${run.startedAt}#${userId}#${run.runId}`, { userId, runId: run.runId, startedAt: run.startedAt, expiresAt: expiresAfter(run.startedAt, 30) });
      return "written";
    },
    async move(userId, { runId }, transition) {
      before.move?.(transition);
      const { from, set, cover, settles, usage } = transition;
      const current = item(`RUNS#${userId}`, `RUN#${runId}`) as RunItem | undefined;
      if (!current || !from.includes(current.state)) return "conflict";
      if (cover && "put" in cover && item(`RUNS#${userId}`, `COVER#${cover.put.startedAt}#${cover.put.runId}`)) return "conflict";
      if (usage) {
        const seen = item(`USER#${userId}`, "USAGE") as UsageItem | undefined;
        const asRead = usage.seen === null ? !seen : !!seen && seen.periodEnd === usage.seen.periodEnd && seen.runs === usage.seen.runs;
        if (!asRead) return "conflict";
      }
      put(`RUNS#${userId}`, `RUN#${runId}`, structuredClone(set) as Record<string, unknown>);
      if (cover && "put" in cover) put(`RUNS#${userId}`, `COVER#${cover.put.startedAt}#${cover.put.runId}`, { ...cover.put });
      if (cover && "delete" in cover) memory.remove(`RUNS#${userId}`, `COVER#${cover.delete.startedAt}#${cover.delete.runId}`);
      if (settles) memory.remove(OPEN_RUNS, `${settles.startedAt}#${userId}#${runId}`);
      if (usage) {
        memory.remove(`USER#${userId}`, "USAGE");
        put(`USER#${userId}`, "USAGE", { ...usage.next });
      }
      return "written";
    },
    async open(before, limit) {
      return keys()
        .filter((key) => key.startsWith(`${OPEN_RUNS}|`) && key.slice(OPEN_RUNS.length + 1) < before)
        .sort()
        .slice(0, limit)
        .map((key) => structuredClone(item(...(key.split("|") as [string, string]))) as unknown as OpenRun);
    },
    async forget(open) {
      memory.remove(OPEN_RUNS, `${open.startedAt}#${open.userId}#${open.runId}`);
    },
  };
  return { runs, before };
}
