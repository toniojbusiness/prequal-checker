import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { PLAN_PRICES_CENTS, WEBHOOK_EVENTS } from "../src/lib/payments.ts";
import { STRIPE_API_VERSION } from "../src/lib/stripe.ts";
import { PRODUCTS, RUN_METER, type SetupDeps, setUpStripe } from "../scripts/stripeSetup.ts";

/** A Stripe account in memory, as much of it as the setup touches: products, prices, meters, portal settings, webhook endpoints. */
function account() {
  const products = new Map<string, Record<string, unknown>>();
  const prices: Array<Record<string, unknown>> = [];
  const meters: Array<Record<string, unknown>> = [];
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
      list: async ({ lookup_keys, product, active }: { lookup_keys?: string[]; product?: string; active?: boolean }) =>
        list(prices.filter((p) => (lookup_keys ? p.lookup_key === lookup_keys[0] : p.product === product) && (active === undefined || p.active === active))),
      create: async (params: Record<string, unknown>) => {
        changes.push(`price+ ${params.lookup_key} ${params.unit_amount}`);
        if (params.transfer_lookup_key) for (const p of prices) if (p.lookup_key === params.lookup_key) p.lookup_key = null;
        // As Stripe answers it: a recurring price is licensed unless it says otherwise.
        const price = { id: `price_${++n}`, active: true, ...params, recurring: { usage_type: "licensed", ...(params.recurring as object) } };
        prices.push(price);
        return price;
      },
      update: async (id: string, params: Record<string, unknown>) => (changes.push(`price~ ${id} ${JSON.stringify(params)}`), Object.assign(prices.find((p) => p.id === id)!, params)),
    },
    billing: {
      meters: {
        list: async () => list(meters),
        create: async (params: Record<string, unknown>) => {
          changes.push(`meter+ ${params.event_name}`);
          const meter = { id: `mtr_${++n}`, status: "active", ...params };
          meters.push(meter);
          return meter;
        },
        reactivate: async (id: string) => (changes.push(`meter~ ${id}`), Object.assign(meters.find((m) => m.id === id)!, { status: "active" })),
      },
    },
    billingPortal: {
      configurations: {
        list: async () => list(portals),
        create: async (params: Record<string, unknown>) => (changes.push(`portal+ ${JSON.stringify((params.metadata as Record<string, string>).oneprofile_portal)}`), portals.push({ id: `bpc_${++n}`, active: true, ...params }), params),
        update: async (id: string, params: Record<string, unknown>) => {
          const portal = portals.find((p) => p.id === id)!;
          // As Stripe answers: the account's default can't be turned off; an empty metadata value removes the key.
          if (portal.is_default && params.active === false) throw Object.assign(new Error("You cannot set `active: false` on your default PortalConfiguration."), { type: "StripeInvalidRequestError" });
          changes.push(`portal~ ${id}`);
          const metadata = Object.fromEntries(Object.entries({ ...(portal.metadata as object), ...(params.metadata as object) }).filter(([, value]) => value !== ""));
          return Object.assign(portal, params, { metadata });
        },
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
  return { stripe, products, prices, meters, portals, endpoints, changes, deps, secret: () => secret };
}

test("the plans' prices are the terms of service's", () => {
  const terms = readFileSync(path.resolve(import.meta.dirname, "../../legal/terms-of-service.md"), "utf8");
  const row = /^\| Price \| \$([\d.]+) a month \| \$([\d.]+) a run \|$/m.exec(terms);
  assert.ok(row, "the terms' price row");
  assert.deepEqual([Math.round(Number(row[1]) * 100), Math.round(Number(row[2]) * 100)], [PLAN_PRICES_CENTS.pro, PLAN_PRICES_CENTS.run]);
});

test("a first setup makes the products, Run's meter, Pro's monthly and Run's metered USD prices by lookup key, the portal's settings, and the webhook endpoint, its secret put in the stack's", async () => {
  const stripe = account();
  const { webhookEndpoint } = await setUpStripe(stripe.deps());
  assert.deepEqual([...stripe.products.keys()], [PRODUCTS.pro.id, PRODUCTS.run.id]);
  assert.deepEqual([stripe.products.get("oneprofile-pro")?.unit_label, stripe.products.get("oneprofile-run")?.unit_label], [undefined, "run"], "Run's unit, as Checkout and invoices name it");
  assert.deepEqual(stripe.meters, [{ id: "mtr_1", status: "active", ...RUN_METER }]);
  assert.deepEqual(RUN_METER, { display_name: "OneProfile runs", event_name: "oneprofile_run", default_aggregation: { formula: "sum" }, customer_mapping: { type: "by_id", event_payload_key: "stripe_customer_id" }, value_settings: { event_payload_key: "value" } });
  assert.deepEqual(stripe.prices.map((p) => [p.lookup_key, p.unit_amount, p.currency, p.recurring, p.product]), [
    ["oneprofile-pro-monthly", 5995, "usd", { usage_type: "licensed", interval: "month", interval_count: 1 }, "oneprofile-pro"],
    ["oneprofile-run-per-run", 999, "usd", { interval: "month", interval_count: 1, usage_type: "metered", meter: "mtr_1" }, "oneprofile-run"],
  ]);
  assert.ok(stripe.prices.every((p) => !("tax_behavior" in p)), "no tax set: Stripe Tax is a later choice");
  assert.deepEqual(stripe.portals.map((p) => (p.metadata as Record<string, string>).oneprofile_portal), ["manage"]);
  const features = stripe.portals[0]?.features as Record<string, Record<string, unknown>>;
  assert.deepEqual([features.subscription_cancel?.mode, features.subscription_cancel?.proration_behavior], ["at_period_end", "none"], "cancelled at the period's end, nothing refunded");
  assert.equal(features.payment_method_update?.enabled, true);
  assert.deepEqual(features.subscription_update, { enabled: false, default_allowed_updates: "", products: "" }, "no move between the plans in the portal (a checkout makes it), and no products listed");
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
  const pro = stripe.prices.find((p) => p.lookup_key === "oneprofile-pro-monthly")!;
  pro.unit_amount = 4995;
  stripe.changes.length = 0;
  await setUpStripe(stripe.deps());
  assert.deepEqual(stripe.changes.filter((c) => c.startsWith("price")), ["price+ oneprofile-pro-monthly 5995", `price~ ${pro.id} {"active":false}`]);
  assert.equal(stripe.prices.filter((p) => p.lookup_key === "oneprofile-pro-monthly").length, 1);
  // Rolling the signing secret: a new endpoint, its secret in the stack's, the old one gone.
  const old = stripe.endpoints[0]?.id;
  await setUpStripe(stripe.deps(), { recreateWebhook: true });
  assert.equal(stripe.endpoints.length, 1);
  assert.notEqual(stripe.endpoints[0]?.id, old);
  assert.equal(stripe.secret(), stripe.endpoints[0]?.secret);
});

test("Starter, a plan there is no more, is archived with its prices, never deleted, and the portal's settings of the plans before are turned off", async () => {
  const stripe = account();
  stripe.products.set("oneprofile-starter", { id: "oneprofile-starter", active: true, name: "OneProfile Starter" });
  stripe.prices.push({ id: "price_starter", active: true, lookup_key: "oneprofile-starter-monthly", product: "oneprofile-starter", unit_amount: 3999 });
  // The first settings made became the account's default, as dev's did, which Stripe won't turn off.
  stripe.portals.push({ id: "bpc_all", active: true, is_default: true, metadata: { oneprofile_portal: "all-plans" } }, { id: "bpc_down", active: true, metadata: { oneprofile_portal: "no-downgrade" } }, { id: "bpc_dashboard", active: true, metadata: {} });
  await setUpStripe(stripe.deps());
  assert.deepEqual([stripe.products.get("oneprofile-starter")?.active, stripe.prices.find((p) => p.id === "price_starter")?.active], [false, false]);
  assert.ok(stripe.changes.includes("product~ oneprofile-starter") && stripe.changes.includes('price~ price_starter {"active":false}'));
  assert.deepEqual(stripe.portals.map((p) => [p.id, p.active]), [["bpc_all", true], ["bpc_down", false], ["bpc_dashboard", true], [stripe.portals[3]?.id, true]], "one of the Dashboard's own is left alone");
  const fallback = stripe.portals[0] as { metadata: Record<string, string>; features: { subscription_update: unknown } };
  assert.deepEqual([fallback.metadata, fallback.features.subscription_update], [{}, { enabled: false, default_allowed_updates: "", products: "" }], "the default: as manage's, no plan moves, and no longer the app's");
  stripe.changes.length = 0;
  await setUpStripe(stripe.deps());
  assert.deepEqual(stripe.changes.filter((c) => !c.startsWith("portal~")), [], "archived already: nothing more");
});

test("Run's meter is found by its event's name: one turned off is turned on again, and one that counts otherwise stops the setup", async () => {
  const stripe = account();
  stripe.meters.push({ id: "mtr_old", status: "inactive", ...RUN_METER });
  await setUpStripe(stripe.deps());
  assert.deepEqual([stripe.meters.length, stripe.meters[0]?.status, stripe.prices.find((p) => p.lookup_key === "oneprofile-run-per-run")?.recurring], [1, "active", { interval: "month", interval_count: 1, usage_type: "metered", meter: "mtr_old" }]);
  const other = account();
  other.meters.push({ id: "mtr_last", status: "active", ...RUN_METER, default_aggregation: { formula: "last" } });
  await assert.rejects(setUpStripe(other.deps()), /doesn't count runs as the backend sends them/);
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
