import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { PLAN_PRICES_CENTS, WEBHOOK_EVENTS, YEARLY_PRICES_CENTS } from "../src/lib/payments.ts";
import { STRIPE_API_VERSION } from "../src/lib/stripe.ts";
import { PRODUCTS, type SetupDeps, setUpStripe } from "../scripts/stripeSetup.ts";

/** A Stripe account in memory, as much of it as the setup touches: products, prices, meters, subscriptions, portal settings, webhook endpoints. */
function account() {
  const products = new Map<string, Record<string, unknown>>();
  const prices: Array<Record<string, unknown>> = [];
  const meters: Array<Record<string, unknown>> = [];
  const subscriptions: Array<{ id: string; status: string; price: string }> = [];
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
      // As Stripe answers: a product that doesn't exist is refused, not an empty list.
      list: async ({ lookup_keys, product, active }: { lookup_keys?: string[]; product?: string; active?: boolean }) =>
        product !== undefined && !products.has(product)
          ? Promise.reject(missing())
          : list(prices.filter((p) => (lookup_keys ? lookup_keys.includes(p.lookup_key as string) : p.product === product) && (active === undefined || p.active === active))),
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
        deactivate: async (id: string) => (changes.push(`meter- ${id}`), Object.assign(meters.find((m) => m.id === id)!, { status: "inactive" })),
      },
    },
    subscriptions: {
      list: async ({ price }: { price: string }) => list(subscriptions.filter((sub) => sub.price === price)),
      cancel: async (id: string, params: Record<string, unknown>) => (changes.push(`subscription- ${id} ${JSON.stringify(params)}`), Object.assign(subscriptions.find((sub) => sub.id === id)!, { status: "canceled" })),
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
  return { stripe, products, prices, meters, subscriptions, portals, endpoints, changes, deps, secret: () => secret };
}

test("the plans' prices are the terms of service's", () => {
  const terms = readFileSync(path.resolve(import.meta.dirname, "../../legal/terms-of-service.md"), "utf8");
  const row = /^\| Price \| \$([\d.,]+) a month, or \$([\d.,]+) a year \| \$([\d.,]+) per profile per run \|$/m.exec(terms);
  assert.ok(row, "the terms' price row");
  const cents = (dollars: string | undefined) => Math.round(Number(dollars?.replace(/,/g, "")) * 100);
  assert.deepEqual([cents(row[1]), cents(row[2]), cents(row[3])], [PLAN_PRICES_CENTS.pro, YEARLY_PRICES_CENTS.pro, PLAN_PRICES_CENTS.run]);
});

test("a first setup makes the products, Pro's monthly and yearly USD prices by lookup key (Run's none), the portal's settings, and the webhook endpoint, its secret put in the stack's", async () => {
  const stripe = account();
  const { webhookEndpoint } = await setUpStripe(stripe.deps());
  assert.deepEqual([...stripe.products.keys()], [PRODUCTS.pro.id, PRODUCTS.run.id, PRODUCTS.business.id]);
  assert.deepEqual([stripe.products.get("oneprofile-business")?.name, stripe.products.get("oneprofile-business")?.metadata], ["OneProfile Business", { plan: "business" }], "Business's product, its prices each an account's own");
  assert.deepEqual([stripe.products.get("oneprofile-pro")?.unit_label, stripe.products.get("oneprofile-run")?.unit_label], [undefined, "run"], "Run's unit, as a run's payment page names it");
  assert.equal(stripe.products.get("oneprofile-run")?.description, "1 computer and any number of profiles, $50 per profile per run, charged when the run starts");
  assert.deepEqual(stripe.meters, [], "no meter: each run is charged as it starts");
  assert.deepEqual(stripe.prices.map((p) => [p.lookup_key, p.unit_amount, p.currency, p.recurring, p.product, p.nickname]), [
    ["oneprofile-pro-monthly-199", 19900, "usd", { usage_type: "licensed", interval: "month", interval_count: 1 }, "oneprofile-pro", "OneProfile Pro, monthly"],
    ["oneprofile-pro-yearly-699", 69900, "usd", { usage_type: "licensed", interval: "year", interval_count: 1 }, "oneprofile-pro", "OneProfile Pro, yearly"],
  ]);
  assert.equal(stripe.products.get("oneprofile-pro")?.description, "2 computers and any number of profiles, billed monthly or yearly");
  assert.ok(stripe.prices.every((p) => !("tax_behavior" in p)), "no tax set: Stripe Tax is a later choice");
  assert.deepEqual(stripe.portals.map((p) => (p.metadata as Record<string, string>).oneprofile_portal), ["manage"]);
  const features = stripe.portals[0]?.features as Record<string, Record<string, unknown>>;
  assert.deepEqual([features.subscription_cancel?.mode, features.subscription_cancel?.proration_behavior], ["at_period_end", "none"], "cancelled at the period's end, nothing refunded");
  assert.equal(features.payment_method_update?.enabled, true);
  assert.deepEqual(
    features.subscription_update,
    { enabled: true, default_allowed_updates: ["price"], products: [{ product: "oneprofile-pro", prices: stripe.prices.map((p) => p.id) }], proration_behavior: "always_invoice", billing_cycle_anchor: "now" },
    "Pro between its monthly and yearly prices alone, at once, a new period from then, invoiced then: no move between the plans in the portal (a checkout makes it)",
  );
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
  const pro = stripe.prices.find((p) => p.lookup_key === "oneprofile-pro-monthly-199")!;
  pro.unit_amount = 4995;
  stripe.changes.length = 0;
  await setUpStripe(stripe.deps());
  assert.deepEqual(stripe.changes.filter((c) => c.startsWith("price")), ["price+ oneprofile-pro-monthly-199 19900", `price~ ${pro.id} {"active":false}`]);
  assert.equal(stripe.prices.filter((p) => p.lookup_key === "oneprofile-pro-monthly-199").length, 1);
  // Rolling the signing secret: a new endpoint, its secret in the stack's, the old one gone.
  const old = stripe.endpoints[0]?.id;
  await setUpStripe(stripe.deps(), { recreateWebhook: true });
  assert.equal(stripe.endpoints.length, 1);
  assert.notEqual(stripe.endpoints[0]?.id, old);
  assert.equal(stripe.secret(), stripe.endpoints[0]?.secret);
});

test("Pro's $59.95 price, under its lookup key before, is archived for the $199 one under its own, never deleted, the subscriptions on it left as they are; a dry run says so and changes nothing", async () => {
  const stripe = account();
  stripe.products.set("oneprofile-pro", { id: "oneprofile-pro", active: true, name: "OneProfile Pro", description: "2 computers and 2 people, billed monthly", metadata: { plan: "pro" } });
  stripe.prices.push({ id: "price_pro_5995", active: true, lookup_key: "oneprofile-pro-monthly", product: "oneprofile-pro", unit_amount: 5995, currency: "usd", recurring: { usage_type: "licensed", interval: "month", interval_count: 1 } });
  stripe.subscriptions.push({ id: "sub_pro", status: "active", price: "price_pro_5995" });
  const lines: string[] = [];
  await setUpStripe(stripe.deps({ say: (line) => lines.push(line) }), { dryRun: true });
  assert.equal(stripe.changes.length, 0, "a dry run changes nothing");
  assert.ok(lines.includes("would create price oneprofile-pro-monthly-199: $199 a month"), lines.join("\n"));
  assert.ok(lines.includes("would create price oneprofile-pro-yearly-699: $699 a year"), lines.join("\n"));
  assert.ok(lines.includes("would archive price price_pro_5995 (oneprofile-pro-monthly, $59.95 a month)"), lines.join("\n"));
  await setUpStripe(stripe.deps());
  assert.deepEqual(stripe.changes.filter((c) => c.startsWith("price") || c.startsWith("product~") || c.startsWith("subscription")), ["product~ oneprofile-pro", "price+ oneprofile-pro-monthly-199 19900", "price+ oneprofile-pro-yearly-699 69900", 'price~ price_pro_5995 {"active":false}']);
  assert.equal(stripe.products.get("oneprofile-pro")?.description, "2 computers and any number of profiles, billed monthly or yearly");
  assert.deepEqual(stripe.prices.map((p) => [p.id, p.lookup_key, p.unit_amount, p.active]), [["price_pro_5995", "oneprofile-pro-monthly", 5995, false], [stripe.prices[1]?.id, "oneprofile-pro-monthly-199", 19900, true], [stripe.prices[2]?.id, "oneprofile-pro-yearly-699", 69900, true]]);
  const portal = (stripe.portals[0]?.features as { subscription_update: { products: unknown } }).subscription_update.products;
  assert.deepEqual(portal, [{ product: "oneprofile-pro", prices: [stripe.prices[1]?.id, stripe.prices[2]?.id] }], "the portal moves Pro between its prices now, never to the $59.95 one");
  assert.equal(stripe.subscriptions[0]?.status, "active", "a subscription on the old price stays on it");
  stripe.changes.length = 0;
  await setUpStripe(stripe.deps());
  assert.deepEqual(stripe.changes.filter((c) => !c.startsWith("portal~")), [], "archived already: nothing more");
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
  assert.deepEqual([fallback.metadata, (fallback.features.subscription_update as { products: unknown }).products], [{}, [{ product: "oneprofile-pro", prices: stripe.prices.filter((p) => p.product === "oneprofile-pro").map((p) => p.id) }]], "the default: as manage's, Pro's prices alone, and no longer the app's");
  stripe.changes.length = 0;
  await setUpStripe(stripe.deps());
  assert.deepEqual(stripe.changes.filter((c) => !c.startsWith("portal~")), [], "archived already: nothing more");
});

/** An account set up for Run billed by the month, as dev and staging were: its meter, its metered price, and a subscription on it. */
function metered(env: SetupDeps["env"] = "dev") {
  const stripe = account();
  stripe.products.set("oneprofile-run", { id: "oneprofile-run", active: true, name: "OneProfile Run", description: "1 computer and any number of profiles, billed by the run", unit_label: "run", metadata: { plan: "run" } });
  stripe.meters.push({ id: "mtr_run", status: "active", event_name: "oneprofile_run" }, { id: "mtr_other", status: "active", event_name: "someone_elses" });
  stripe.prices.push({ id: "price_run", active: true, lookup_key: "oneprofile-run-per-run", product: "oneprofile-run", unit_amount: 999, recurring: { usage_type: "metered" } });
  stripe.subscriptions.push({ id: "sub_run", status: "active", price: "price_run" }, { id: "sub_run_old", status: "canceled", price: "price_run" });
  return { ...stripe, deps: () => stripe.deps({ env }) };
}

test("Run billed by the month is retired: its metered price archived, its meter turned off, and in dev and staging its subscriptions cancelled, nothing invoiced", async () => {
  for (const env of ["dev", "staging"] as const) {
    const stripe = metered(env);
    await setUpStripe(stripe.deps());
    assert.deepEqual(
      stripe.changes.filter((c) => !c.startsWith("portal") && !c.startsWith("webhook") && !c.startsWith("product+") && !c.startsWith("price+")),
      ["product~ oneprofile-run", 'subscription- sub_run {"prorate":false,"invoice_now":false}', 'price~ price_run {"active":false}', "meter- mtr_run"],
      env,
    );
    assert.deepEqual([stripe.meters.map((m) => m.status), stripe.subscriptions.map((sub) => sub.status)], [["inactive", "active"], ["canceled", "canceled"]], "another's meter left alone");
    stripe.changes.length = 0;
    await setUpStripe(stripe.deps());
    assert.deepEqual(stripe.changes.filter((c) => !c.startsWith("portal~")), [], "retired already: nothing more");
  }
  // In prod, a subscription on it is a customer's: the setup stops, cancelling none.
  const prod = metered("prod");
  await assert.rejects(setUpStripe(prod.deps()), /1 subscription is on Run's retired price price_run/);
  assert.equal(prod.subscriptions[0]?.status, "active");
});

test("an endpoint whose secret the stack doesn't have, or of another API version, is made anew; a dry run changes nothing, on an empty account too", async () => {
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
