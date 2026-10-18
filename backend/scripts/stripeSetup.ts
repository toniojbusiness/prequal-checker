import type Stripe from "stripe";
import { BUSINESS_PRODUCT, INTERVALS, type Interval, PLAN_PRICES_CENTS, PRICE_LOOKUP_KEYS, PRICED_PLANS, type PricedPlan, priceCents, RETIRED_PRICE_LOOKUP_KEYS, RUN_PRODUCT, WEBHOOK_EVENTS } from "../src/lib/payments.ts";
import { PLANS, type PlanId } from "../src/lib/plans.ts";
import { PORTAL_METADATA_KEY, PORTAL_SETTINGS, STRIPE_API_VERSION } from "../src/lib/stripe.ts";

/**
 * Sets up an environment's Stripe account (docs/deployment.md, section 9), from an operator's
 * computer with their own AWS credentials, the account's secret key read from Secrets Manager:
 * the plans' products (Pro's with its monthly and yearly prices, found by lookup key, never by id; Run's with
 * none, as each run is charged its amount as it starts, POST /runs; Business's with none of its
 * own, as each account the owner invites is given a price of its own, POST /admin/business, which
 * this leaves as they are); what plans no longer use
 * archived, never deleted, as it has history (Starter's product and prices, Run's metered price,
 * and the meter of runs it billed by, turned off), and in dev and staging the subscriptions still
 * on Run's metered price cancelled; the customer portal's settings (Pro's move between its monthly
 * and yearly prices among them); and the webhook endpoint for
 * the environment's API, whose signing secret goes in the stack's PaymentWebhookSecret. Run again,
 * it changes only what differs: a new price for a plan whose price changed (its lookup key moved
 * to it, the old one archived; or under a new lookup key, the prices of the keys before archived),
 * the portal's settings, the endpoint's events; and it makes the
 * endpoint anew, with a new secret, only where asked or where the stack's secret isn't one of Stripe's.
 */

/** Each plan's product, by an id of ours. */
export const PRODUCTS: Readonly<Record<PlanId, { id: string; name: string; description: string; unitLabel?: string }>> = {
  pro: { id: "oneprofile-pro", name: "OneProfile Pro", description: "2 computers and any number of profiles, billed monthly or yearly" },
  // Its unit, as the page where a customer confirms a run's payment names it: "1 run".
  run: { id: RUN_PRODUCT, name: "OneProfile Run", description: `1 computer and any number of profiles, ${dollars(PLAN_PRICES_CENTS.run)} per profile per run, charged when the run starts`, unitLabel: "run" },
  business: { id: BUSINESS_PRODUCT, name: "OneProfile Business", description: "Any number of computers and profiles, several at once, by invitation: billed monthly at the price agreed for the account" },
};

/** The products of plans there are no more, archived with their prices: kept, as subscriptions and invoices refer to them. */
export const RETIRED_PRODUCTS: readonly string[] = ["oneprofile-starter"];

/** The meter Run's runs were once billed by, at the month's end: turned off, as each run is now charged as it starts. */
export const RETIRED_METER_EVENT = "oneprofile_run";

/** What the setup works with: the account's API, the stack's outputs, and the webhook's secret. */
export interface SetupDeps {
  env: "dev" | "staging" | "prod";
  stripe: Pick<Stripe, "products" | "prices" | "billingPortal" | "webhookEndpoints" | "billing" | "subscriptions">;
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
  const retrieved = (id: string) =>
    stripe.products.retrieve(id).catch((err: unknown) => {
      if ((err as { code?: string }).code === "resource_missing") return null;
      throw err;
    });
  if (deps.live && deps.env !== "prod") throw new Error(`${deps.env} takes a Stripe test key: live keys are for prod alone, at launch`);
  say(`Stripe ${deps.live ? "LIVE" : "test"} mode, ${deps.env}, API ${STRIPE_API_VERSION}`);

  for (const plan of PLANS) {
    const product = PRODUCTS[plan];
    const wanted = { name: product.name, description: product.description, metadata: { plan }, ...(product.unitLabel ? { unit_label: product.unitLabel } : {}) };
    const existing = await retrieved(product.id);
    if (!existing) await act(`create product ${product.id}`, () => stripe.products.create({ id: product.id, ...wanted }));
    else if (existing.name !== wanted.name || existing.description !== wanted.description || existing.metadata?.plan !== plan || (existing.unit_label ?? undefined) !== product.unitLabel || !existing.active) {
      await act(`update product ${product.id}`, () => stripe.products.update(product.id, { ...wanted, active: true }));
    } else say(`product ${product.id}: as it should be`);
  }

  // Each priced plan's price for each interval, by its lookup key: the ids the portal's move between them lists (null in a dry run, for one not made yet).
  const priceIds = new Map<string, string | null>();
  for (const plan of PRICED_PLANS) {
    const product = PRODUCTS[plan];
    for (const interval of INTERVALS) {
      const lookupKey = PRICE_LOOKUP_KEYS[plan][interval];
      const [current] = (await stripe.prices.list({ lookup_keys: [lookupKey], limit: 1 })).data;
      const amount = priceCents(plan, interval);
      const recurring = current?.recurring;
      const right =
        current &&
        current.unit_amount === amount &&
        current.currency === "usd" &&
        recurring?.interval === interval &&
        recurring.interval_count === 1 &&
        recurring.usage_type === "licensed" &&
        current.active &&
        (typeof current.product === "string" ? current.product : current.product.id) === product.id;
      if (right) {
        say(`price ${lookupKey}: ${current.id}, ${dollars(amount)} a ${interval}`);
        priceIds.set(lookupKey, current.id);
        continue;
      }
      // A price's amount can't change: a new one takes the lookup key, and the old one is archived.
      const made = await act(`create price ${lookupKey}: ${dollars(amount)} a ${interval}${current ? `, in place of ${current.id}` : ""}`, () =>
        stripe.prices.create({
          product: product.id,
          currency: "usd",
          unit_amount: amount,
          recurring: { interval, interval_count: 1 },
          lookup_key: lookupKey,
          transfer_lookup_key: true,
          metadata: { plan },
          nickname: `${product.name}, ${interval === "year" ? "yearly" : "monthly"}`,
        }),
      );
      priceIds.set(lookupKey, made?.id ?? null);
      if (current?.active) await act(`archive price ${current.id}`, () => stripe.prices.update(current.id, { active: false }));
    }
  }

  // The plans' prices before, under lookup keys of their own: archived, never deleted, and the subscriptions on them left as they are.
  for (const plan of PRICED_PLANS) {
    const retired = RETIRED_PRICE_LOOKUP_KEYS[plan];
    for (const price of retired.length ? (await stripe.prices.list({ lookup_keys: [...retired], active: true, limit: 100 })).data : []) {
      await act(`archive price ${price.id} (${price.lookup_key}, ${dollars(price.unit_amount ?? 0)} a month)`, () => stripe.prices.update(price.id, { active: false }));
    }
  }

  // Run's product keeps no price: its metered one archived, and in dev and staging the subscriptions still on it cancelled.
  // A dry run on an account that has none yet: Stripe refuses a missing product's prices, so it has none.
  const runPrices = (await retrieved(RUN_PRODUCT)) ? (await stripe.prices.list({ product: RUN_PRODUCT, limit: 100 })).data : [];
  for (const price of runPrices) {
    const live = (await stripe.subscriptions.list({ price: price.id, status: "all", limit: 100 })).data.filter((subscription) => !["canceled", "incomplete_expired"].includes(subscription.status));
    if (live.length && deps.env === "prod") throw new Error(`${live.length} subscription${live.length === 1 ? " is" : "s are"} on Run's retired price ${price.id}: move ${live.length === 1 ? "it" : "them"} by hand first`);
    for (const subscription of live) await act(`cancel subscription ${subscription.id} on Run's retired price ${price.id}`, () => stripe.subscriptions.cancel(subscription.id, { prorate: false, invoice_now: false }));
    if (price.active) await act(`archive price ${price.id} (${price.lookup_key ?? RUN_PRODUCT})`, () => stripe.prices.update(price.id, { active: false }));
  }
  if (!runPrices.length || runPrices.every((price) => !price.active)) say(`product ${RUN_PRODUCT}: no active price, as it should be`);
  for (const meter of (await stripe.billing.meters.list({ limit: 100 })).data.filter((found) => found.event_name === RETIRED_METER_EVENT && found.status === "active")) {
    await act(`deactivate meter ${RETIRED_METER_EVENT} (${meter.id})`, () => stripe.billing.meters.deactivate(meter.id));
  }

  // Plans there are no more: no one may buy them again, and what they billed stays as it was.
  for (const id of RETIRED_PRODUCTS) {
    const retired = await retrieved(id);
    for (const price of retired ? (await stripe.prices.list({ product: id, active: true, limit: 100 })).data : []) {
      await act(`archive price ${price.id} (${price.lookup_key ?? id})`, () => stripe.prices.update(price.id, { active: false }));
    }
    if (retired?.active) await act(`archive product ${id}`, () => stripe.products.update(id, { active: false }));
    else say(`product ${id}: ${retired ? "archived" : "none"}, as it should be`);
  }

  // The portal: the card, the invoices, Pro between monthly and yearly, and cancelling Pro. No move
  // between the plans: Run has no subscription to move to, so the app's Switch opens a checkout.
  const configurations = await stripe.billingPortal.configurations.list({ limit: 100 });
  const wantedPortal = {
    name: "OneProfile: your subscription",
    business_profile: { headline: "OneProfile: your subscription", privacy_policy_url: `${deps.downloadsUrl}/legal/privacy-policy.html`, terms_of_service_url: `${deps.downloadsUrl}/legal/terms-of-service.html` },
    default_return_url: `${deps.downloadsUrl}/billing/done.html`,
    features: {
      customer_update: { enabled: false },
      invoice_history: { enabled: true },
      payment_method_update: { enabled: true },
      // At the period's end: the terms keep access until the period ends, and refund nothing.
      subscription_cancel: { enabled: true, mode: "at_period_end" as const, proration_behavior: "none" as const, cancellation_reason: { enabled: true, options: ["too_expensive", "missing_features", "switched_service", "unused", "other"] as Array<"too_expensive" | "missing_features" | "switched_service" | "unused" | "other"> } },
      // Pro's prices alone, monthly and yearly (no plan's before, archived, nor Business's own): the move
      // takes effect at once and starts a new billing period then, invoiced at once: the yearly price
      // less the month's unused part, or the year's unused part credited to the monthly charges after
      // (the terms, section 6), as GET /billing/switch quotes it. The billing day kept instead would
      // make a yearly move buy only the rest of a year from the first month's day. None is scheduled
      // for the period's end: the portal can't cancel a subscription with a change scheduled.
      subscription_update: {
        enabled: true,
        default_allowed_updates: ["price" as const],
        products: PRICED_PLANS.map((plan) => ({ product: PRODUCTS[plan].id, prices: INTERVALS.map((interval) => priceIdOf(priceIds, plan, interval)) })),
        proration_behavior: "always_invoice" as const,
        billing_cycle_anchor: "now" as const,
      },
    },
    metadata: { [PORTAL_METADATA_KEY]: PORTAL_SETTINGS },
  };
  const ours = configurations.data.filter((configuration) => configuration.active && configuration.metadata?.[PORTAL_METADATA_KEY]);
  const found = ours.find((configuration) => configuration.metadata?.[PORTAL_METADATA_KEY] === PORTAL_SETTINGS);
  if (found) await act(`update portal settings ${PORTAL_SETTINGS} (${found.id})`, () => stripe.billingPortal.configurations.update(found.id, wantedPortal));
  else await act(`create portal settings ${PORTAL_SETTINGS}`, () => stripe.billingPortal.configurations.create(wantedPortal));
  // Settings of the plans before (every plan, no move down to Starter): off, as nothing opens them;
  // but the account's default can't be turned off, so it is made as `manage` is, and no longer ours.
  for (const old of ours.filter((configuration) => configuration !== found)) {
    const name = old.metadata?.[PORTAL_METADATA_KEY];
    if (old.is_default) await act(`update default portal settings ${name} (${old.id}): as ${PORTAL_SETTINGS}'s, no longer the app's`, () => stripe.billingPortal.configurations.update(old.id, { ...wantedPortal, metadata: { [PORTAL_METADATA_KEY]: "" } }));
    else await act(`deactivate portal settings ${name} (${old.id})`, () => stripe.billingPortal.configurations.update(old.id, { active: false }));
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

/** The id of the plan's price for `interval`, as the setup found or made it; in a dry run, a placeholder for one not made yet. */
function priceIdOf(priceIds: ReadonlyMap<string, string | null>, plan: PricedPlan, interval: Interval): string {
  return priceIds.get(PRICE_LOOKUP_KEYS[plan][interval]) ?? `(new ${PRICE_LOOKUP_KEYS[plan][interval]})`;
}

/** `cents` in dollars, whole dollars without cents: "$199", "$19.95". */
function dollars(cents: number): string {
  return `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;
}
