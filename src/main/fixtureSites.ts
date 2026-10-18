import { CATEGORY_ORDER, type Category } from "../shared/categories";
import type { ProfileProgress, SiteInfo, SiteRecord } from "../shared/types";

/**
 * Made-up sites for trying the sidebar at scale (`--snapshot --fixture-sites <n>`, and the site
 * list's e2e test): `count` of them across every category, about a third with an account on the
 * profile in use, a few needing it or failed, most sign-ups simple (none that needed an emailed
 * code), and the other profile ahead on some. Nothing in it is a real site, address or profile
 * value, and the same count always makes the same fixture.
 */
export interface SiteFixture {
  sites: SiteInfo[];
  /** The profile in use's ledger. */
  records: Record<string, SiteRecord>;
  /** The other profile's progress. */
  other: Pick<ProfileProgress, "accounts" | "done" | "skipped">;
}

const BRANDS = ["North", "Harbor", "Maple", "Summit", "Cedar", "Bright", "Golden", "Silver", "Blue", "Stone", "River", "Prairie", "Union", "Pacific", "Liberty", "Crown"];
/** Words that make each category's names read as such ("Maple Dental"). */
const WORDS: Partial<Record<Category, string[]>> = {
  "retail-apparel": ["Outfitters", "Apparel", "Shoes", "Denim"],
  "retail-beauty": ["Beauty", "Cosmetics"],
  "retail-home": ["Home", "Furniture", "Linens"],
  dining: ["Grill", "Pizza", "Cafe"],
  travel: ["Air", "Hotels", "Cruises"],
  dental: ["Dental", "Smiles", "Orthodontics"],
  vision: ["Vision", "Eyecare", "Optical"],
  health: ["Health", "Clinic", "Medical"],
  pharmacy: ["Pharmacy"],
  fitness: ["Fitness", "Yoga"],
  pets: ["Pet Supply", "Vet"],
};

/** A small, seeded generator: the same fixture every time. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

export function fixtureSites(count: number): SiteFixture {
  const next = random(count);
  const sites: SiteInfo[] = [];
  const records: Record<string, SiteRecord> = {};
  const other: SiteFixture["other"] = { accounts: [], done: [], skipped: [] };
  const now = Date.parse("2026-10-11T18:00:00Z");
  const prequals = Math.min(12, Math.round(count / 100));
  const signupCategories = CATEGORY_ORDER.filter((c) => c !== "finance");
  for (let i = 0; i < count; i++) {
    const prequal = i < prequals;
    // Retail more often than the rest, as the real list has it.
    const category: Category = prequal ? "finance" : next() < 0.55 ? signupCategories[Math.floor(next() * 12)]! : signupCategories[Math.floor(next() * signupCategories.length)]!;
    const words = WORDS[category] ?? [category === "finance" ? "Bank" : "Store"];
    const name = `${BRANDS[i % BRANDS.length]} ${words[Math.floor(next() * words.length)]} ${Math.floor(i / BRANDS.length) + 1}`;
    const id = `fixture-${i + 1}${prequal ? "" : "-signup"}`;
    const at = new Date(now - Math.floor(next() * 14 * 24) * 3_600_000).toISOString();
    const roll = next();
    // Most sign-ups are simple; never one that needed an emailed code, nor every fifth.
    const simple = !prequal && !(roll >= 0.34 && roll < 0.38) && !(roll >= 0.43 && roll < 0.44) && i % 5 !== 0;
    sites.push({ id, name, kind: prequal ? "prequal" : "signup", domain: `${name.toLowerCase().replace(/[^a-z0-9]+/g, "")}.example`, category, simple, ssn: prequal });
    if (roll < 0.34) records[id] = prequal ? { state: "submitted", done: true, reason: "Submitted.", at, prequal: { result: "offers", said: "" } } : { state: "submitted", done: true, reason: "Sign-up sent.", at, account: "created", password: "main" };
    else if (roll < 0.38) records[id] = { state: "parked", done: false, reason: "It needs the code the site emailed you.", at, need: "code" };
    else if (roll < 0.40) records[id] = { state: "parked", done: false, reason: "It needs Home park filled in.", at, need: "question" };
    else if (roll < 0.43) records[id] = { state: "failed", done: false, reason: "Couldn't find the Create account button.", at };
    else if (roll < 0.44) records[id] = { state: "parked", done: false, reason: "It needs the code the site emailed you.", at, need: "code", skipped: "Its code never reaches this profile's email" };
    // The other profile has most of the first's, and some of its own.
    const theirs = (roll < 0.34 && next() < 0.8) || next() < 0.12;
    if (theirs) (prequal ? other.done : other.accounts).push(id);
  }
  return { sites, records, other };
}

/**
 * Made-up outcomes over the app's own site list, for the Overview filled in
 * (`--snapshot <dir> --overview-shot`): nearly every site done on the profile in use, a handful
 * needing it (codes, to review) or failed, a few left out, and the other profile a
 * way behind. `everyDone` (the ad pictures, --ad-shots): every site done on the profile in use.
 * Outcomes only: no site is run, and the same list always makes the same fixture.
 */
export function overviewFixture(sites: SiteInfo[], everyDone = false): SiteFixture {
  const next = random(sites.length);
  const records: Record<string, SiteRecord> = {};
  const other: SiteFixture["other"] = { accounts: [], done: [], skipped: [] };
  const now = Date.parse("2026-10-16T09:00:00Z");
  for (const [i, site] of sites.entries()) {
    const at = new Date(now - Math.floor(next() * 10 * 24) * 3_600_000).toISOString();
    const roll = next();
    // Prequalifications and quotes all done but one prequalification; sign-ups 99% done.
    const left = everyDone ? 1 : site.kind === "signup" ? roll : site.kind === "prequal" && i === sites.findIndex((s) => s.kind === "prequal") + 3 ? 0.005 : 1;
    if (left < 0.004) records[site.id] = { state: "parked", done: false, reason: "It needs the code the site emailed you.", at, need: "code" };
    else if (left < 0.0065) records[site.id] = { state: "ready-to-submit", done: false, reason: "Form filled. Review it in the panel, and submit it yourself if it looks right.", at, need: "review" };
    else if (left < 0.0085) records[site.id] = { state: "failed", done: false, reason: "Couldn't find the Create account button.", at };
    else if (site.kind === "prequal") records[site.id] = { state: "submitted", done: true, reason: "Submitted.", at, prequal: { result: next() < 0.7 ? "offers" : "approved", said: "" } };
    else if (site.kind === "quote") records[site.id] = { state: "results", done: true, reason: "Quote shown.", at };
    else records[site.id] = { state: "submitted", done: true, reason: "Sign-up sent.", at, account: "created", password: "main" };
    // The other profile has about four in five of the first's done.
    if (records[site.id]!.done && next() < 0.8) (site.kind === "signup" ? other.accounts : other.done).push(site.id);
  }
  return { sites, records, other };
}
