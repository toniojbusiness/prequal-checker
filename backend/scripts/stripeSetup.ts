import type Stripe from "stripe";
import { PRICE_LOOKUP_KEYS, WEBHOOK_EVENTS } from "../src/lib/payments.ts";
import { PLANS, type PlanId } from "../src/lib/plans.ts";
import { PORTAL_METADATA_KEY, STRIPE_API_VERSION } from "../src/lib/stripe.ts";

/**
 * Sets up an environment's Stripe account (docs/deployment.md, section 9), from an operator's
 * computer with their own AWS credentials, the account's secret key read from Secrets Manager:
 * the plans' products and monthly prices (found by lookup key, never by id), the customer portal's
 * two settings, and the webhook endpoint for the environment's API, whose signing secret goes in
 * the stack's PaymentWebhookSecret. Run again, it changes only what differs: a new price for a plan
 * whose amount changed (its lookup key moved to it, the old one archived), the portal's settings,
 * the endpoint's events; and it makes the endpoint anew, with a new secret, only where asked or
 * where the stack's secret isn't one of Stripe's.
 */

/** What Stripe charges for each plan, in cents, monthly, in US dollars: the terms of service's prices (legal/terms-of-service.md, section 4). */
export const PLAN_PRICES_CENTS: Readonly<Record<PlanId, number>> = { starter: 3999, pro: 5995 };

/** Each plan's product, by an id of ours. */
export const PRODUCTS: Readonly<Record<PlanId, { id: string; name: string; description: string }>> = {
  starter: { id: "oneprofile-starter", name: "OneProfile Starter", description: "1 computer and 1 person" },
  pro: { id: "oneprofile-pro", name: "OneProfile Pro", description: "2 computers and 2 people" },
};

/** What the setup works with: the account's API, the stack's outputs, and the webhook's secret. */
export interface SetupDeps {
  env: "dev" | "staging" | "prod";
  stripe: Pick<Stripe, "products" | "prices" | "billingPortal" | "webhookEndpoints">;
  /** Whether the key is a live one (sk_live_, rk_live_): only prod's may be, with --live. */
  live: boolean;
  /** The stack's API base URL and downloads URL. */
  apiUrl: string;
  downloadsUrl: string;
  /** The stack's webhook secret, as it is (a random placeholder until Stripe's is put in it), and putting Stripe's in it. */
  webhookSecret: { read(): Promise<string>; write(value: string): Promise<void> };
  /** Where each line of what was done goes. */
  say(line: string): void;
}

export interface SetupOptions {
  /** Make the webhook endpoint anew, with a new signing secret (rolling it). */
  recreateWebhook?: boolean;
  /** Change nothing: say what would change. */
  dryRun?: boolean;
}

/** Sets the account up, as the file's comment says, and resolves to the webhook endpoint's id. */
export async function setUpStripe(deps: SetupDeps, options: SetupOptions = {}): Promise<{ webhookEndpoint: string | null }> {
  const { stripe, say } = deps;
  const dry = options.dryRun === true;
  const act = async <T>(what: string, work: () => Promise<T>): Promise<T | null> => {
    say(`${dry ? "would " : ""}${what}`);
    return dry ? null : work();
  };
  if (deps.live && deps.env !== "prod") throw new Error(`${deps.env} takes a Stripe test key: live keys are for prod alone, at launch`);
  say(`Stripe ${deps.live ? "LIVE" : "test"} mode, ${deps.env}, API ${STRIPE_API_VERSION}`);

  const prices: Partial<Record<PlanId, string>> = {};
  for (const plan of PLANS) {
    const product = PRODUCTS[plan];
    const wanted = { name: product.name, description: product.description, metadata: { plan } };
    const existing = await stripe.products.retrieve(product.id).catch((err: unknown) => {
      if ((err as { code?: string }).code === "resource_missing") return null;
      throw err;
    });
    if (!existing) await act(`create product ${product.id}`, () => stripe.products.create({ id: product.id, ...wanted }));
    else if (existing.name !== wanted.name || existing.description !== wanted.description || existing.metadata?.plan !== plan || !existing.active) {
      await act(`update product ${product.id}`, () => stripe.products.update(product.id, { ...wanted, active: true }));
    } else say(`product ${product.id}: as it should be`);

    const lookupKey = PRICE_LOOKUP_KEYS[plan];
    const [current] = (await stripe.prices.list({ lookup_keys: [lookupKey], limit: 1 })).data;
    const amount = PLAN_PRICES_CENTS[plan];
    const right = current && current.unit_amount === amount && current.currency === "usd" && current.recurring?.interval === "month" && current.recurring.interval_count === 1 && current.active && (typeof current.product === "string" ? current.product : current.product.id) === product.id;
    if (right) {
      say(`price ${lookupKey}: ${current.id}, $${(amount / 100).toFixed(2)} a month`);
      prices[plan] = current.id;
      continue;
    }
    // A price's amount can't change: a new one takes the lookup key, and the old one is archived.
    const made = await act(`create price ${lookupKey}: $${(amount / 100).toFixed(2)} a month${current ? `, in place of ${current.id}` : ""}`, () =>
      stripe.prices.create({ product: product.id, currency: "usd", unit_amount: amount, recurring: { interval: "month", interval_count: 1 }, lookup_key: lookupKey, transfer_lookup_key: true, metadata: { plan }, nickname: `${product.name}, monthly` }),
    );
    if (current?.active) await act(`archive price ${current.id}`, () => stripe.prices.update(current.id, { active: false }));
    prices[plan] = made?.id ?? current?.id ?? "(new)";
  }

  // The portal: every plan, or none lower than Pro (an account with more than Starter allows).
  const configurations = await stripe.billingPortal.configurations.list({ limit: 100 });
  for (const settings of ["all-plans", "no-downgrade"] as const) {
    const plans: PlanId[] = settings === "all-plans" ? ["starter", "pro"] : ["pro"];
    const wanted = {
      name: settings === "all-plans" ? "OneProfile: every plan" : "OneProfile: no move down to Starter",
      business_profile: { headline: "OneProfile: your subscription", privacy_policy_url: `${deps.downloadsUrl}/legal/privacy-policy.html`, terms_of_service_url: `${deps.downloadsUrl}/legal/terms-of-service.html` },
      default_return_url: `${deps.downloadsUrl}/billing/done.html`,
      features: {
        customer_update: { enabled: false },
        invoice_history: { enabled: true },
        payment_method_update: { enabled: true },
        // At the period's end: the terms keep access until the month paid for ends, and refund nothing.
        subscription_cancel: { enabled: true, mode: "at_period_end" as const, proration_behavior: "none" as const, cancellation_reason: { enabled: true, options: ["too_expensive", "missing_features", "switched_service", "unused", "other"] as Array<"too_expensive" | "missing_features" | "switched_service" | "unused" | "other"> } },
        // A move between the plans is charged at once, with credit for the unused time, as the terms say Stripe shows before it is confirmed.
        subscription_update: {
          enabled: true,
          default_allowed_updates: ["price"] as Array<"price">,
          proration_behavior: "always_invoice" as const,
          products: plans.map((plan) => ({ product: PRODUCTS[plan].id, prices: [prices[plan] ?? ""] })),
        },
      },
      metadata: { [PORTAL_METADATA_KEY]: settings },
    };
    const found = configurations.data.find((configuration) => configuration.metadata?.[PORTAL_METADATA_KEY] === settings && configuration.active);
    if (found) await act(`update portal settings ${settings} (${found.id})`, () => stripe.billingPortal.configurations.update(found.id, wanted));
    else await act(`create portal settings ${settings}`, () => stripe.billingPortal.configurations.create(wanted));
  }

  // The webhook endpoint, for this environment's API, at the SDK's API version.
  const url = `${deps.apiUrl.replace(/\/+$/, "")}/webhooks/stripe`;
  const events = [...WEBHOOK_EVENTS];
  const endpoints = (await stripe.webhookEndpoints.list({ limit: 100 })).data.filter((endpoint) => endpoint.url === url);
  const stored = await deps.webhookSecret.read();
  const [endpoint, ...extra] = endpoints;
  for (const other of extra) await act(`delete duplicate webhook endpoint ${other.id}`, () => stripe.webhookEndpoints.del(other.id));
  const why =
    !endpoint ? "none for this API yet" : options.recreateWebhook ? "asked to (a new signing secret)" : endpoint.api_version !== STRIPE_API_VERSION ? `its API version is ${endpoint.api_version ?? "the account's"}` : !stored.startsWith("whsec_") ? "the stack's secret isn't its signing secret" : null;
  if (endpoint && !why) {
    const same = endpoint.status === "enabled" && [...endpoint.enabled_events].sort().join() === [...events].sort().join();
    if (same) say(`webhook endpoint ${endpoint.id}: as it should be, ${url}`);
    else await act(`update webhook endpoint ${endpoint.id}: its events, enabled`, () => stripe.webhookEndpoints.update(endpoint.id, { enabled_events: events, disabled: false }));
    return { webhookEndpoint: endpoint.id };
  }
  const made = await act(`create webhook endpoint for ${url} (${why})`, async () => {
    const created = await stripe.webhookEndpoints.create({ url, enabled_events: events, api_version: STRIPE_API_VERSION as Stripe.WebhookEndpointCreateParams.ApiVersion, description: `OneProfile ${deps.env}`, metadata: { oneprofile_env: deps.env } });
    if (!created.secret) throw new Error("Stripe made the webhook endpoint without its signing secret");
    // The new secret first, then the old endpoint goes: no event is signed with a secret the stack doesn't have for longer than that.
    await deps.webhookSecret.write(created.secret);
    say(`put webhook endpoint ${created.id}'s signing secret in the stack's PaymentWebhookSecret`);
    return created;
  });
  if (endpoint) await act(`delete webhook endpoint ${endpoint.id}`, () => stripe.webhookEndpoints.del(endpoint.id));
  return { webhookEndpoint: made?.id ?? null };
}
