import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { WEBHOOK_EVENTS } from "../src/lib/payments.ts";
import { STRIPE_API_VERSION } from "../src/lib/stripe.ts";
import { PLAN_PRICES_CENTS, PRODUCTS, type SetupDeps, setUpStripe } from "../scripts/stripeSetup.ts";

/** A Stripe account in memory, as much of it as the setup touches: products, prices, portal settings, webhook endpoints. */
function account() {
  const products = new Map<string, Record<string, unknown>>();
  const prices: Array<Record<string, unknown>> = [];
  const portals: Array<Record<string, unknown>> = [];
  const endpoints: Array<Record<string, unknown>> = [];
  const changes: string[] = [];
  let n = 0;
  const missing = () => Object.assign(new Error("No such product"), { code: "resource_missing" });
  const list = <T>(data: T[]) => Promise.resolve({ object: "list", data, has_more: false });
  const stripe = {
    products: {
      retrieve: async (id: string) => products.get(id) ?? Promise.reject(missing()),
      create: async (params: Record<string, unknown>) => (changes.push(`product+ ${params.id}`), products.set(params.id as string, { active: true, ...params }), params),
      update: async (id: string, params: Record<string, unknown>) => (changes.push(`product~ ${id}`), products.set(id, { ...products.get(id), ...params })),
    },
    prices: {
      list: async ({ lookup_keys: [key] }: { lookup_keys: string[] }) => list(prices.filter((p) => p.lookup_key === key)),
      create: async (params: Record<string, unknown>) => {
        changes.push(`price+ ${params.lookup_key} ${params.unit_amount}`);
        if (params.transfer_lookup_key) for (const p of prices) if (p.lookup_key === params.lookup_key) p.lookup_key = null;
        const price = { id: `price_${++n}`, active: true, ...params };
        prices.push(price);
        return price;
      },
      update: async (id: string, params: Record<string, unknown>) => (changes.push(`price~ ${id} ${JSON.stringify(params)}`), Object.assign(prices.find((p) => p.id === id)!, params)),
    },
    billingPortal: {
      configurations: {
        list: async () => list(portals),
        create: async (params: Record<string, unknown>) => (changes.push(`portal+ ${JSON.stringify((params.metadata as Record<string, string>).oneprofile_portal)}`), portals.push({ id: `bpc_${++n}`, active: true, ...params }), params),
        update: async (id: string, params: Record<string, unknown>) => (changes.push(`portal~ ${id}`), Object.assign(portals.find((p) => p.id === id)!, params)),
      },
    },
    webhookEndpoints: {
      list: async () => list(endpoints),
      create: async (params: Record<string, unknown>) => {
        changes.push(`webhook+ ${params.url}`);
        const endpoint = { id: `we_${++n}`, status: "enabled", secret: `whsec_${n}`, ...params };
        endpoints.push(endpoint);
        return endpoint;
      },
      update: async (id: string, params: Record<string, unknown>) => (changes.push(`webhook~ ${id}`), Object.assign(endpoints.find((e) => e.id === id)!, params)),
      del: async (id: string) => (changes.push(`webhook- ${id}`), endpoints.splice(endpoints.findIndex((e) => e.id === id), 1)),
    },
  };
  let secret = "randomplaceholderofthestack0123456789";
  const deps = (more: Partial<SetupDeps> = {}): SetupDeps => ({
    env: "dev",
    stripe: stripe as unknown as SetupDeps["stripe"],
    live: false,
    apiUrl: "https://abc.execute-api.us-east-1.amazonaws.com",
    downloadsUrl: "https://d1example.cloudfront.net",
    webhookSecret: { read: async () => secret, write: async (value) => void (secret = value) },
    say: () => undefined,
    ...more,
  });
  return { stripe, products, prices, portals, endpoints, changes, deps, secret: () => secret };
}

test("the plans' prices are the terms of service's", () => {
  const terms = readFileSync(path.resolve(import.meta.dirname, "../../legal/terms-of-service.md"), "utf8");
  const row = /^\| Price \| \$([\d.]+) a month \| \$([\d.]+) a month \|$/m.exec(terms);
  assert.ok(row, "the terms' price row");
  assert.deepEqual([Math.round(Number(row[1]) * 100), Math.round(Number(row[2]) * 100)], [PLAN_PRICES_CENTS.starter, PLAN_PRICES_CENTS.pro]);
});

test("a first setup makes the products, monthly USD prices by lookup key, both portal settings, and the webhook endpoint, its secret put in the stack's", async () => {
  const stripe = account();
  const { webhookEndpoint } = await setUpStripe(stripe.deps());
  assert.deepEqual([...stripe.products.keys()], [PRODUCTS.starter.id, PRODUCTS.pro.id]);
  assert.deepEqual(stripe.prices.map((p) => [p.lookup_key, p.unit_amount, p.currency, p.recurring, p.product]), [
    ["oneprofile-starter-monthly", 3999, "usd", { interval: "month", interval_count: 1 }, "oneprofile-starter"],
    ["oneprofile-pro-monthly", 5995, "usd", { interval: "month", interval_count: 1 }, "oneprofile-pro"],
  ]);
  assert.ok(stripe.prices.every((p) => !("tax_behavior" in p)), "no tax set: Stripe Tax is a later choice");
  const settings: Record<string, Record<string, Record<string, unknown>>> = Object.fromEntries(stripe.portals.map((p) => [(p.metadata as Record<string, string>).oneprofile_portal, p.features as Record<string, Record<string, unknown>>]));
  assert.deepEqual(Object.keys(settings), ["all-plans", "no-downgrade"]);
  assert.deepEqual(settings["all-plans"]?.subscription_update?.products, [{ product: "oneprofile-starter", prices: ["price_1"] }, { product: "oneprofile-pro", prices: ["price_2"] }]);
  assert.deepEqual(settings["no-downgrade"]?.subscription_update?.products, [{ product: "oneprofile-pro", prices: ["price_2"] }]);
  for (const features of Object.values(settings)) {
    assert.deepEqual([features.subscription_cancel?.mode, features.subscription_cancel?.proration_behavior], ["at_period_end", "none"], "cancelled at the period's end, nothing refunded");
    assert.equal(features.payment_method_update?.enabled, true);
    assert.equal(features.subscription_update?.proration_behavior, "always_invoice");
  }
  assert.equal(stripe.portals[0]?.default_return_url, "https://d1example.cloudfront.net/billing/done.html");
  assert.deepEqual(stripe.endpoints.map((e) => [e.url, e.api_version, e.enabled_events]), [["https://abc.execute-api.us-east-1.amazonaws.com/webhooks/stripe", STRIPE_API_VERSION, [...WEBHOOK_EVENTS]]]);
  assert.equal(webhookEndpoint, stripe.endpoints[0]?.id);
  assert.equal(stripe.secret(), stripe.endpoints[0]?.secret);
});

test("run again, it changes only the portal's settings (to what they say); a changed price is a new one, the old archived; the endpoint is made anew only when asked", async () => {
  const stripe = account();
  await setUpStripe(stripe.deps());
  stripe.changes.length = 0;
  await setUpStripe(stripe.deps());
  assert.deepEqual(stripe.changes.filter((c) => !c.startsWith("portal~")), [], "nothing else");
  // The price changed in Stripe by hand: the right one comes back, under the lookup key.
  stripe.prices[1]!.unit_amount = 4995;
  stripe.changes.length = 0;
  await setUpStripe(stripe.deps());
  assert.deepEqual(stripe.changes.filter((c) => c.startsWith("price")), ["price+ oneprofile-pro-monthly 5995", 'price~ price_2 {"active":false}']);
  assert.equal(stripe.prices.filter((p) => p.lookup_key === "oneprofile-pro-monthly").length, 1);
  // Rolling the signing secret: a new endpoint, its secret in the stack's, the old one gone.
  const old = stripe.endpoints[0]?.id;
  await setUpStripe(stripe.deps(), { recreateWebhook: true });
  assert.equal(stripe.endpoints.length, 1);
  assert.notEqual(stripe.endpoints[0]?.id, old);
  assert.equal(stripe.secret(), stripe.endpoints[0]?.secret);
});

test("an endpoint whose secret the stack doesn't have, or of another API version, is made anew; a dry run changes nothing", async () => {
  const stripe = account();
  await setUpStripe(stripe.deps());
  stripe.endpoints[0]!.api_version = "2024-06-20";
  await setUpStripe(stripe.deps());
  assert.equal(stripe.endpoints[0]?.api_version, STRIPE_API_VERSION);
  // The stack made anew: its secret is a placeholder again.
  await stripe.deps().webhookSecret.write("anotherrandomplaceholder");
  await setUpStripe(stripe.deps());
  assert.match(stripe.secret(), /^whsec_/);
  const fresh = account();
  const lines: string[] = [];
  await setUpStripe(fresh.deps({ say: (line) => lines.push(line) }), { dryRun: true });
  assert.deepEqual(fresh.changes, []);
  assert.ok(lines.some((line) => line.startsWith("would create webhook endpoint")));
});

test("a live key is refused outside prod", async () => {
  for (const env of ["dev", "staging"] as const) await assert.rejects(setUpStripe(account().deps({ env, live: true })), /test key/);
  await setUpStripe(account().deps({ env: "prod", live: true }));
});
