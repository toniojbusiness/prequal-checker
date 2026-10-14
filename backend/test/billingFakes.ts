import type { SubscriptionItem } from "../src/lib/accounts.ts";
import { type PaymentProvider, type PortalSettings, type ProviderSubscription, SignatureInvalid, type WebhookEvent } from "../src/lib/payments.ts";
import type { PlanId } from "../src/lib/plans.ts";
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

/** A payment provider in memory: its customers and subscriptions, what each call was asked, and the events it signs. */
export function fakeProvider() {
  const calls: Array<{ call: string; [field: string]: unknown }> = [];
  const customers = new Map<string, { userId: string; email: string | null }>();
  const subscriptions = new Map<string, ProviderSubscription>();
  /** The events whose "signature" is good: by the signature header that carries them. */
  const signed = new Map<string, { body: string; event: WebhookEvent }>();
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
    async createPortal(request: { customerId: string; returnUrl: string; settings: PortalSettings; switchTo?: { subscription: ProviderSubscription; plan: PlanId } }) {
      calls.push({ call: "createPortal", customerId: request.customerId, returnUrl: request.returnUrl, settings: request.settings, switchTo: request.switchTo ? { subscription: request.switchTo.subscription.id, plan: request.switchTo.plan } : null });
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
  };
  let n = 0;
  return {
    provider,
    calls,
    customers,
    subscriptions,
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
