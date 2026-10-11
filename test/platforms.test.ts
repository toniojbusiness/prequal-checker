// Each sign-up's platform, from its family import or its own `platform`, and the cap on any one.
import assert from "node:assert/strict";
import { test } from "node:test";
import { adapters, sitePlatform } from "../src/main/adapters";
import type { Adapter } from "../src/main/adapters/types";
import { overCap, platformCounts, platformOf } from "../src/main/platforms";

const site = (id: string, platform?: string): Adapter => ({ kind: "signup", id, name: id, startUrl: `https://${id}.com/`, allowedDomains: [`${id}.com`], ...(platform ? { platform } : {}), fill: async () => "final-step" });

test("a site with no family import or platform of its own is its own platform", () => {
  assert.deepEqual(platformOf(site("example-signup")), { id: "own:example-signup", name: "example-signup", shared: false });
});

test("a family import gives the family's platform, a known one's by its file's name", () => {
  assert.deepEqual(platformOf(site("allbirds-signup"), "shopify-accounts"), { id: "shopify", name: "Shopify", shared: true });
  // Families added later for a known platform join it without an edit.
  assert.equal(platformOf(site("a-signup"), "sfcc-stores").id, "sfcc");
  assert.equal(platformOf(site("b-signup"), "magento-2").id, "magento");
  assert.deepEqual(platformOf(site("c-signup"), "outdoor-brands"), { id: "outdoor-brands", name: "Outdoor brands", shared: true });
  assert.deepEqual(platformOf(site("d-signup"), "chicos-fas"), { id: "chicos-fas", name: "Chico's FAS", shared: true });
});

test("the adapter's own platform wins over its family import", () => {
  assert.equal(platformOf(site("e-signup", "sfcc"), "outdoor-brands").id, "sfcc");
  assert.deepEqual(platformOf(site("f-signup", "acme-id")), { id: "acme-id", name: "Acme id", shared: true });
});

test("the registry gives the app's sites their platforms: Shopify stores from the family, SFCC stores by their own", () => {
  const byId = (id: string) => sitePlatform(adapters.find((a) => a.id === id)!);
  assert.equal(byId("allbirds-signup").id, "shopify");
  assert.equal(byId("wrangler-signup").id, "sfcc");
  assert.equal(byId("chase").shared, false);
});

test("a shared platform over 20% of the sign-ups is named, with its count; sites of their own never are", () => {
  const signups = [
    ...Array.from({ length: 3 }, (_, i) => site(`shop${i}-signup`)).map((adapter) => ({ adapter, platform: platformOf(adapter, "shopify-accounts") })),
    ...Array.from({ length: 7 }, (_, i) => site(`own${i}-signup`)).map((adapter) => ({ adapter, platform: platformOf(adapter) })),
  ];
  const counts = platformCounts(signups);
  assert.deepEqual([counts.total, counts.own, counts.shared.map((c) => [c.platform.id, c.sites.length])], [10, 7, [["shopify", 3]]]);
  assert.deepEqual(overCap(counts), [
    "Shopify holds 3 of the 10 sign-ups (30%), over the 20% cap: one platform's limit must not take that many at once. Keep it to 2 or fewer, or add sign-ups on other platforms first.",
  ]);
  const extra = site("own7-signup");
  assert.deepEqual(overCap(platformCounts([...signups.slice(1), { adapter: extra, platform: platformOf(extra) }])), [], "2 of 10 is at the cap, not over it");
});

test("the app's sign-ups are within the cap", () => {
  const signups = adapters.filter((a) => a.kind === "signup").map((adapter) => ({ adapter, platform: sitePlatform(adapter) }));
  assert.deepEqual(overCap(platformCounts(signups)), []);
});
