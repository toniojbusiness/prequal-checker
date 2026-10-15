import type Stripe from "stripe";
import { PLAN_PRICES_CENTS, PRICE_LOOKUP_KEYS, RUN_METER_EVENT, WEBHOOK_EVENTS } from "../src/lib/payments.ts";
import { METERED_PLAN, PLANS, type PlanId } from "../src/lib/plans.ts";
import { PORTAL_METADATA_KEY, PORTAL_SETTINGS, STRIPE_API_VERSION } from "../src/lib/stripe.ts";

/**
 * Sets up an environment's Stripe account (docs/deployment.md, section 9), from an operator's
 * computer with their own AWS credentials, the account's secret key read from Secrets Manager:
 * the plans' products and prices (found by lookup key, never by id): Pro's monthly, and Run's per
 * run, on a meter of runs that the backend sends each run to (POST /runs); the products of plans
 * retired (Starter) archived with their prices, never deleted, as they have history; the customer
 * portal's settings; and the webhook endpoint for the environment's API, whose signing secret goes
 * in the stack's PaymentWebhookSecret. Run again, it changes only what differs: a new price for a
 * plan whose price changed (its lookup key moved to it, the old one archived), the portal's
 * settings, the endpoint's events; and it makes the endpoint anew, with a new secret, only where
 * asked or where the stack's secret isn't one of Stripe's.
 */

/** Each plan's product, by an id of ours. */
export const PRODUCTS: Readonly<Record<PlanId, { id: string; name: string; description: string; unitLabel?: string }>> = {
  pro: { id: "oneprofile-pro", name: "OneProfile Pro", description: "2 computers and 2 people, billed monthly" },
  // Its unit, as Checkout, invoices and receipts name it: "$9.99 per run".
  run: { id: "oneprofile-run", name: "OneProfile Run", description: "1 computer and any number of profiles, billed by the run", unitLabel: "run" },
};

/** The products of plans there are no more, archived with their prices: kept, as subscriptions and invoices refer to them. */
export const RETIRED_PRODUCTS: readonly string[] = ["oneprofile-starter"];

/** Run's meter: each run's event counts its value (1), summed over the billing period, for the customer it names. */
export const RUN_METER = {
  display_name: "OneProfile runs",
  event_name: RUN_METER_EVENT,
  default_aggregation: { formula: "sum" as const },
  customer_mapping: { type: "by_id" as const, event_payload_key: "stripe_customer_id" },
  value_settings: { event_payload_key: "value" },
};

/** What the setup works with: the account's API, the stack's outputs, and the webhook's secret. */
export interface SetupDeps {
  env: "dev" | "staging" | "prod";
  stripe: Pick<Stripe, "products" | "prices" | "billingPortal" | "webhookEndpoints" | "billing">;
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

  // Run's meter, by its event's name: one a Stripe account, as every run's event goes to it.
  const meters = (await stripe.billing.meters.list({ limit: 100 })).data.filter((meter) => meter.event_name === RUN_METER_EVENT);
  let meter = meters.find((found) => found.status === "active") ?? null;
  if (meter) {
    if (meter.default_aggregation.formula !== RUN_METER.default_aggregation.formula || meter.customer_mapping.event_payload_key !== RUN_METER.customer_mapping.event_payload_key || meter.value_settings.event_payload_key !== RUN_METER.value_settings.event_payload_key) {
      throw new Error(`Meter ${meter.id} (${RUN_METER_EVENT}) doesn't count runs as the backend sends them, and a meter's settings can't change: deactivate it in Stripe's Dashboard and run this again`);
    }
    say(`meter ${RUN_METER_EVENT}: ${meter.id}`);
  } else if (meters[0]) {
    const inactive = meters[0];
    meter = await act(`reactivate meter ${RUN_METER_EVENT} (${inactive.id})`, () => stripe.billing.meters.reactivate(inactive.id));
  } else meter = await act(`create meter ${RUN_METER_EVENT}`, () => stripe.billing.meters.create(RUN_METER));

  for (const plan of PLANS) {
    const product = PRODUCTS[plan];
    const wanted = { name: product.name, description: product.description, metadata: { plan }, ...(product.unitLabel ? { unit_label: product.unitLabel } : {}) };
    const existing = await stripe.products.retrieve(product.id).catch((err: unknown) => {
      if ((err as { code?: string }).code === "resource_missing") return null;
      throw err;
    });
    if (!existing) await act(`create product ${product.id}`, () => stripe.products.create({ id: product.id, ...wanted }));
    else if (existing.name !== wanted.name || existing.description !== wanted.description || existing.metadata?.plan !== plan || (existing.unit_label ?? undefined) !== product.unitLabel || !existing.active) {
      await act(`update product ${product.id}`, () => stripe.products.update(product.id, { ...wanted, active: true }));
    } else say(`product ${product.id}: as it should be`);

    const lookupKey = PRICE_LOOKUP_KEYS[plan];
    const [current] = (await stripe.prices.list({ lookup_keys: [lookupKey], limit: 1 })).data;
    const amount = PLAN_PRICES_CENTS[plan];
    const metered = plan === METERED_PLAN;
    const per = metered ? "a run, billed monthly" : "a month";
    const recurring = current?.recurring;
    const right =
      current &&
      current.unit_amount === amount &&
      current.currency === "usd" &&
      recurring?.interval === "month" &&
      recurring.interval_count === 1 &&
      recurring.usage_type === (metered ? "metered" : "licensed") &&
      (!metered || (!!meter && recurring.meter === meter.id)) &&
      current.active &&
      (typeof current.product === "string" ? current.product : current.product.id) === product.id;
    if (right) {
      say(`price ${lookupKey}: ${current.id}, $${(amount / 100).toFixed(2)} ${per}`);
      continue;
    }
    // A price's amount can't change: a new one takes the lookup key, and the old one is archived.
    await act(`create price ${lookupKey}: $${(amount / 100).toFixed(2)} ${per}${current ? `, in place of ${current.id}` : ""}`, () =>
      stripe.prices.create({
        product: product.id,
        currency: "usd",
        unit_amount: amount,
        // Run's: the runs the meter counted in the month, invoiced at its end.
        recurring: { interval: "month", interval_count: 1, ...(metered ? { usage_type: "metered" as const, meter: meter?.id ?? "" } : {}) },
        lookup_key: lookupKey,
        transfer_lookup_key: true,
        metadata: { plan },
        nickname: `${product.name}, ${metered ? "per run" : "monthly"}`,
      }),
    );
    if (current?.active) await act(`archive price ${current.id}`, () => stripe.prices.update(current.id, { active: false }));
  }

  // Plans there are no more: no one may buy them again, and what they billed stays as it was.
  for (const id of RETIRED_PRODUCTS) {
    const retired = await stripe.products.retrieve(id).catch((err: unknown) => {
      if ((err as { code?: string }).code === "resource_missing") return null;
      throw err;
    });
    for (const price of retired ? (await stripe.prices.list({ product: id, active: true, limit: 100 })).data : []) {
      await act(`archive price ${price.id} (${price.lookup_key ?? id})`, () => stripe.prices.update(price.id, { active: false }));
    }
    if (retired?.active) await act(`archive product ${id}`, () => stripe.products.update(id, { active: false }));
    else say(`product ${id}: ${retired ? "archived" : "none"}, as it should be`);
  }

  // The portal: the card, the invoices and cancelling. No move between the plans: Stripe's portal
  // can't move a subscription to or from Run's price billed by use, so the app's Switch opens a checkout.
  const configurations = await stripe.billingPortal.configurations.list({ limit: 100 });
  const wantedPortal = {
    name: "OneProfile: your subscription",
    business_profile: { headline: "OneProfile: your subscription", privacy_policy_url: `${deps.downloadsUrl}/legal/privacy-policy.html`, terms_of_service_url: `${deps.downloadsUrl}/legal/terms-of-service.html` },
    default_return_url: `${deps.downloadsUrl}/billing/done.html`,
    features: {
      customer_update: { enabled: false },
      invoice_history: { enabled: true },
      payment_method_update: { enabled: true },
      // At the period's end: the terms keep access until the period ends, and refund nothing; Run's last runs are invoiced then.
      subscription_cancel: { enabled: true, mode: "at_period_end" as const, proration_behavior: "none" as const, cancellation_reason: { enabled: true, options: ["too_expensive", "missing_features", "switched_service", "unused", "other"] as Array<"too_expensive" | "missing_features" | "switched_service" | "unused" | "other"> } },
      // Off, with no products left listed: Stripe checks those of the plans before, Starter's archived price among them.
      subscription_update: { enabled: false, default_allowed_updates: "" as const, products: "" as const },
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
