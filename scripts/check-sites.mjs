// Fails the build, naming each problem, when a site file breaks the rules in docs/adding-a-site.md:
// - its adapter id differs from its file name, or two sites share an id,
// - a sign-up's id doesn't end in "-signup",
// - its start URL isn't https, or its host is outside allowedDomains (or allowedDomains is empty),
// - a file under src/main/sites/ has a console.log or DIAG line left from exploring,
// - its `emailed` declaration names no sender, or a link domain outside allowedDomains,
// - a sign-up's file or family file shows something it needs beyond its form (a code box marked
//   `emailed: true`, a government ID question, a test run that emails) that neither its `emailed`
//   nor its `asks` says, so the simple sign-ups (src/main/simpleSignups.ts) never take it,
// - a review-only rate check (PrequalAdapter.reviewOnly) doesn't fill with fillRateCheck, or sets
//   something that submits,
// - one shared platform (src/main/platforms.ts) holds more than 22% of the sign-ups.
// It bundles the generated registry and loads it in plain Node, which exits with the message; an
// equivalent check while Electron's main process loads would leave the app hanging instead.
//
// Run by build.mjs after scripts/sites.mjs, or directly: `node scripts/check-sites.mjs`.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fail, GENERATED, isMain, loadTs, ROOT, SITES_DIR, writeSites } from "./sites.mjs";

/**
 * The registry's site files with their adapters and families, the app's own URL rule, its
 * platforms, and what a sign-up's source shows it needs (src/main/simpleSignups.ts).
 */
export function loadSites() {
  return loadTs(
    `export { siteFamilies, siteFiles } from "./${GENERATED}"; export { isAllowedUrl } from "./src/main/adapters"; export { overCap, PLATFORM_CAP, platformCounts, platformOf } from "./src/main/platforms"; export { undeclaredAsks } from "./src/main/simpleSignups";`,
    "check-sites-entry.ts",
  );
}

/** Every sign-up's platform, and the counts per platform, from what loadSites loaded. */
export function signupPlatforms({ siteFiles, siteFamilies, platformOf, platformCounts }) {
  const signups = siteFiles
    .filter(([, adapter]) => adapter?.kind === "signup")
    .map(([file, adapter]) => ({ adapter, platform: platformOf(adapter, siteFamilies[file]) }));
  return platformCounts(signups);
}

/** Every .ts file under src/main/sites/, families included. */
function sourceFiles(dir) {
  return readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sourceFiles(`${dir}/${e.name}`) : e.name.endsWith(".ts") ? [`${dir}/${e.name}`] : [],
  );
}

/**
 * What keeps a hard-pull application (HardPullAdapter) from being one the app can never submit:
 * its id ends in "-apply"; its file fills with fillApplication (src/main/adapters/kit/application.ts),
 * which sets StepRules.hardPull, and never calls fillSteps itself nor sets anything that submits;
 * and it declares no soft-pull wording, as it isn't one.
 */
function hardPullProblems(id, adapter, source) {
  const problems = [];
  if (!id.endsWith("-apply")) problems.push(`a hard-pull application's id must end in "-apply", not "${id}"`);
  if (!/\bfillApplication\(/.test(source)) problems.push("a hard-pull application fills with fillApplication (adapters/kit/application.ts), which never submits it");
  if (/\bfillSteps\(/.test(source)) problems.push("a hard-pull application never calls fillSteps itself: fillApplication does, with StepRules.hardPull");
  if (/\b(allowSubmit|prequalSubmit|signUp)\b/.test(source) || /\bhardPull\s*:\s*false\b/.test(source)) problems.push("a hard-pull application never sets allowSubmit, prequalSubmit, signUp or hardPull: false");
  if ("softPullPhrases" in adapter) problems.push("a hard-pull application has no softPullPhrases: it isn't a soft pull");
  return problems;
}

/** A site file's source and its family file's, where it imports one: what the site's runs do. */
function sourceOf(file, family) {
  return [`${SITES_DIR}/${file}`, ...(family ? [`${SITES_DIR}/families/${family}.ts`] : [])].map((f) => readFileSync(path.join(ROOT, f), "utf8")).join("\n");
}

/**
 * What keeps a review-only rate check (PrequalAdapter.reviewOnly) one the app can never submit:
 * its file (or family file) fills with fillRateCheck (src/main/adapters/kit/rateCheck.ts), which
 * sets StepRules.reviewOnly, and never calls fillSteps itself nor sets anything that submits. And
 * the other way: a file that fills with fillRateCheck declares `reviewOnly: true`, so the app
 * shows it as filled for the user to submit.
 */
function reviewOnlyProblems(adapter, source) {
  const problems = [];
  const fills = /\bfillRateCheck\(/.test(source);
  if (adapter.reviewOnly !== true) return fills ? ["a site that fills with fillRateCheck declares `reviewOnly: true`"] : [];
  if (!fills) problems.push("a review-only rate check fills with fillRateCheck (adapters/kit/rateCheck.ts), which never submits it");
  if (/\bfillSteps\(/.test(source)) problems.push("a review-only rate check never calls fillSteps itself: fillRateCheck does, with StepRules.reviewOnly");
  if (/\b(allowSubmit|prequalSubmit|signUp)\b/.test(source) || /\breviewOnly\s*:\s*false\b/.test(source)) problems.push("a review-only rate check never sets allowSubmit, prequalSubmit, signUp or reviewOnly: false");
  return problems;
}

export async function checkSites() {
  const problems = [];
  let loaded;
  try {
    loaded = await loadSites();
  } catch (err) {
    fail([`loading the sites failed: ${err?.errors?.map((e) => e.text).join("; ") || err?.message || err}`]);
  }
  const { siteFiles, siteFamilies, isAllowedUrl, overCap, undeclaredAsks } = loaded;
  const byId = new Map();
  for (const [file, adapter] of siteFiles) {
    const where = `${SITES_DIR}/${file}`;
    if (!adapter || typeof adapter !== "object" || typeof adapter.id !== "string") {
      problems.push(`${where}: has no default export adapter (\`export default { ... } satisfies SignupAdapter\`)`);
      continue;
    }
    const { id, kind, startUrl, allowedDomains } = adapter;
    const expected = file.slice(0, -".ts".length);
    if (id !== expected) problems.push(`${where}: id "${id}" must equal the file name "${expected}"`);
    if (byId.has(id)) problems.push(`${where}: id "${id}" is already used by ${SITES_DIR}/${byId.get(id)}`);
    else byId.set(id, file);
    if (kind === "signup" && !id.endsWith("-signup")) problems.push(`${where}: a sign-up's id must end in "-signup", not "${id}"`);
    if (kind === "quote" && !id.endsWith("-quote")) problems.push(`${where}: a quote's id must end in "-quote", not "${id}"`);
    if (kind === "hardpull") problems.push(...hardPullProblems(id, adapter, sourceOf(file, siteFamilies[file])).map((p) => `${where}: ${p}`));
    else if (id.endsWith("-apply")) problems.push(`${where}: an id ending in "-apply" is a hard-pull application's: set \`kind: "hardpull"\``);
    if (kind === undefined || kind === "prequal") problems.push(...reviewOnlyProblems(adapter, sourceOf(file, siteFamilies[file])).map((p) => `${where}: ${p}`));
    else if (adapter.reviewOnly !== undefined) problems.push(`${where}: only a prequalification can be a review-only rate check`);
    let url = null;
    try {
      url = new URL(startUrl);
    } catch {
      problems.push(`${where}: startUrl "${startUrl}" is not a URL`);
    }
    if (!Array.isArray(allowedDomains) || allowedDomains.length === 0) {
      problems.push(`${where}: allowedDomains is empty`);
    } else if (url && url.protocol !== "https:") {
      problems.push(`${where}: startUrl "${startUrl}" must be https`);
    } else if (url && !isAllowedUrl(adapter, startUrl)) {
      problems.push(`${where}: startUrl host "${url.hostname}" is outside allowedDomains (${allowedDomains.join(", ")})`);
    }
    const { emailed } = adapter;
    if (emailed) {
      if (!Array.isArray(emailed.from) || !emailed.from.length || emailed.from.some((s) => typeof s !== "string" || !/^([^@\s]+@)?[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(s))) {
        problems.push(`${where}: emailed.from must list sender addresses or domains, e.g. ["example.com"]`);
      }
      if ("link" in emailed && !isAllowedUrl(adapter, `https://${emailed.link}/`)) {
        problems.push(`${where}: emailed.link "${emailed.link}" is outside allowedDomains (${allowedDomains.join(", ")})`);
      }
    }
    if (kind === "signup") problems.push(...undeclaredAsks(adapter, sourceOf(file, siteFamilies[file])).map((p) => `${where}: ${p}`));
  }
  // One platform's limit (Shopify's codes per address) must never again take most of the app.
  for (const message of overCap(signupPlatforms(loaded))) problems.push(`platforms: ${message} (counts: node scripts/platforms.mjs)`);
  for (const file of sourceFiles(SITES_DIR)) {
    readFileSync(path.join(ROOT, file), "utf8")
      .split("\n")
      .forEach((line, i) => {
        if (/\bconsole\.log\b|\bDIAG\b/.test(line)) problems.push(`${file}:${i + 1}: remove the console.log or DIAG line (use ctx.log)`);
      });
  }
  if (problems.length) fail(problems);
}

if (isMain(import.meta.url)) {
  writeSites();
  await checkSites();
}
