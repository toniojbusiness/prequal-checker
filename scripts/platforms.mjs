// Prints how many sign-ups each platform holds (src/main/platforms.ts): every shared platform,
// most first, with its share and the cap the build holds it to (22%), then how many sign-ups are
// on sites of their own. `--sites` lists each shared platform's sign-ups too.
//
//   node scripts/platforms.mjs [--sites]
import { loadSites, signupPlatforms } from "./check-sites.mjs";
import { writeSites } from "./sites.mjs";

writeSites();
const loaded = await loadSites();
const { shared, own, total } = signupPlatforms(loaded);
const cap = Math.floor(total * loaded.PLATFORM_CAP);
const width = Math.max(...shared.map((c) => c.platform.name.length), "On their own sites".length);
const row = (name, count, note = "") => `${name.padEnd(width)}  ${String(count).padStart(4)}  ${`${((count / total) * 100).toFixed(1)}%`.padStart(6)}${note}`;
console.log(`${total} sign-ups. No shared platform may hold more than ${Math.round(loaded.PLATFORM_CAP * 100)}% of them (${cap}).\n`);
for (const c of shared) {
  console.log(row(c.platform.name, c.sites.length, c.sites.length > cap ? "  OVER THE CAP" : ""));
  if (process.argv.includes("--sites")) console.log(`  ${c.sites.join(" ")}`);
}
console.log(row("On their own sites", own));
