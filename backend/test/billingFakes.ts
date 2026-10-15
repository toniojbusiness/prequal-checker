import type { SubscriptionItem, UsageItem } from "../src/lib/accounts.ts";
import { type PaymentProvider, type ProviderSubscription, SignatureInvalid, type WebhookEvent } from "../src/lib/payments.ts";
import type { CoverItem, RunItem, Runs } from "../src/lib/runs.ts";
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

/** A payment provider in memory: its customers and subscriptions, what each call was asked, the runs it was told of, and the events it signs. */
export function fakeProvider() {
  const calls: Array<{ call: string; [field: string]: unknown }> = [];
  const customers = new Map<string, { userId: string; email: string | null }>();
  const subscriptions = new Map<string, ProviderSubscription>();
  /** The events whose "signature" is good: by the signature header that carries them. */
  const signed = new Map<string, { body: string; event: WebhookEvent }>();
  /** The runs it counted, by identifier, as Stripe's meter counts one event an identifier. */
  const runs = new Map<string, { customerId: string; at: string }>();
  /** Makes the next calls of `call` fail, as Stripe not answering would. */
  const failing = new Set<string>();
  const fail = (call: string) => {
    if (failing.has(call)) throw new Error(`Stripe didn't answer ${call}`);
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
    async createPortal(request) {
      calls.push({ call: "createPortal", ...request });
      return { url: "https://billing.stripe.com/p/session/test_1" };
    },
    async endSubscription(id) {
      calls.push({ call: "endSubscription", id });
      fail("endSubscription");
      const found = subscriptions.get(id);
      if (found && found.status !== "canceled") subscriptions.set(id, { ...found, status: "canceled", endedAt: "2026-10-14T12:00:00Z" });
    },
    async recordRun(request) {
      calls.push({ call: "recordRun", ...request });
      fail("recordRun");
      if (!runs.has(request.identifier)) runs.set(request.identifier, { customerId: request.customerId, at: request.at });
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
  };
  let n = 0;
  return {
    provider,
    calls,
    customers,
    subscriptions,
    runs,
    failing,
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
 * run counted), checking the conditions tableRuns gives DynamoDB. `before.bill` runs before a
 * billing's conditions are checked, for a test to make it lose a race.
 */
export function memoryRuns(memory: ReturnType<typeof memoryAccounts>) {
  const { item, put, keys } = memory;
  const before: { bill?: () => void } = {};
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
    async start(userId, run) {
      if (item(`RUNS#${userId}`, `RUN#${run.runId}`)) return "conflict";
      put(`RUNS#${userId}`, `RUN#${run.runId}`, { ...run });
      return "written";
    },
    async bill(userId, { runId, at, cover, seen, usage }) {
      before.bill?.();
      const current = item(`USER#${userId}`, "USAGE") as UsageItem | undefined;
      const asRead = seen === null ? !current : !!current && current.periodEnd === seen.periodEnd && current.runs === seen.runs;
      if (item(`RUNS#${userId}`, `RUN#${runId}`)?.state !== "pending" || item(`RUNS#${userId}`, `COVER#${cover.startedAt}#${cover.runId}`) || !asRead) return "conflict";
      put(`RUNS#${userId}`, `RUN#${runId}`, { state: "billed", billedAt: at });
      put(`RUNS#${userId}`, `COVER#${cover.startedAt}#${cover.runId}`, { ...cover });
      memory.remove(`USER#${userId}`, "USAGE");
      put(`USER#${userId}`, "USAGE", { ...usage });
      return "written";
    },
  };
  return { runs, before };
}
