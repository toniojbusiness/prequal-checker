// Site categories: what a new site's name and domain say, the known sites' table, and a site
// file's own category over both.
import assert from "node:assert/strict";
import test from "node:test";
import { adapters } from "../src/main/adapters";
import { knownTwice, siteCategory } from "../src/main/siteCategories";
import { CATEGORIES, deriveCategory } from "../src/shared/categories";

test("a new site's name or domain says its category, health care first", () => {
  const cases: Array<[string, string, string]> = [
    ["Aspen Dental", "aspendental.com", "dental"],
    ["Smile Brands", "smilebrands.com", "dental"],
    ["Bright Now", "brightnow-dental.com", "dental"],
    ["Coastal Orthodontics", "coastalortho.com", "dental"],
    ["America's Best Contacts & Eyeglasses", "americasbest.com", "vision"],
    ["LensCrafters", "lenscrafters-optical.com", "vision"],
    ["Costco Pharmacy", "costco.com", "pharmacy"],
    ["One Medical", "onemedical.com", "health"],
    ["Banfield Pet Hospital", "banfield.com", "pets"],
    ["Planet Fitness", "planetfitness.com", "fitness"],
    ["Sam's Pizza", "samspizza.com", "dining"],
    ["Hyatt Hotels", "hyatt.com", "travel"],
    ["Cat Footwear", "catfootwear.com", "retail-apparel"],
    ["Lenovo", "lenovo.com", "retail-general"],
    ["Acme Beauty", "acme.com", "retail-beauty"],
  ];
  for (const [name, domain, category] of cases) assert.equal(deriveCategory(name, domain), category, name);
});

test("a site file's own category wins, then the known sites', then finance for a prequalification", () => {
  assert.equal(siteCategory({ id: "glossier-signup", name: "Glossier", kind: "signup", category: "retail-home" }, "glossier.com"), "retail-home");
  assert.equal(siteCategory({ id: "glossier-signup", name: "Glossier", kind: "signup" }, "glossier.com"), "retail-beauty");
  assert.equal(siteCategory({ id: "new-bank", name: "New Dental Bank", kind: "prequal" }, "newbank.com"), "finance");
  assert.equal(siteCategory({ id: "new-dental-signup", name: "Grove Dental", kind: "signup" }, "grovedental.com"), "dental");
});

test("every site has one category the list knows", () => {
  assert.deepEqual(knownTwice(), []);
  for (const a of adapters) assert.ok(Object.hasOwn(CATEGORIES, siteCategory(a, new URL(a.startUrl).hostname)), a.id);
});
