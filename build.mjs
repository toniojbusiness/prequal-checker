import { build } from "esbuild";
import { cp, mkdir, rm } from "node:fs/promises";
import { backendFor } from "./scripts/backend.mjs";
import { buildMode, mainDefines, noSites, siteInputs, SITES_BUNDLE } from "./scripts/catalog.mjs";
import { checkSites } from "./scripts/check-sites.mjs";
import { writeSites } from "./scripts/sites.mjs";

// The backend the app talks to: PQ_ENV's environment (dev by default), from config/backend.json.
const backend = backendFor();

// Which app (PQ_BUILD, scripts/catalog.mjs): "internal", the default, with every site of
// src/main/sites/ in it, as the owner's runs, the spool runners and the workers adding sites use
// it; or "customer", with none, its sites loaded from the backend's signed catalog (GET /sites).
// npm run release builds customer, and refuses a build that has a site in it.
const mode = buildMode();
const customer = mode === "customer";

// The site registry first: src/main/sites.generated.ts, then the rules every site file must meet.
writeSites();
if (!customer) await checkSites();

await rm("dist", { recursive: true, force: true });
await mkdir("dist/renderer", { recursive: true });

const common = { bundle: true, sourcemap: true, target: "es2023", logLevel: "warning" };

const [main] = await Promise.all([
  build({
    ...common,
    entryPoints: ["src/main/main.ts"],
    outfile: "dist/main.js",
    platform: "node",
    format: "cjs",
    external: ["electron"],
    define: mainDefines(mode, backend),
    ...(customer ? { plugins: [noSites], metafile: true } : {}),
  }),
  // Every site on its own, for a spool runner of another checkout to load (src/main/siteBundles.ts).
  ...(customer ? [] : [build({ ...SITES_BUNDLE, ...common, outfile: "dist/sites.js" })]),
  build({ ...common, entryPoints: ["src/preload/preload.ts"], outfile: "dist/preload.js", platform: "node", format: "cjs", external: ["electron"] }),
  build({ ...common, entryPoints: ["src/renderer/renderer.ts"], outfile: "dist/renderer/renderer.js", platform: "browser", format: "iife" }),
  // A Mac's Keychain screen (src/main/keychainScreen.ts), its own page with its own preload.
  build({ ...common, entryPoints: ["src/preload/keychain.ts"], outfile: "dist/keychainPreload.js", platform: "node", format: "cjs", external: ["electron"] }),
  build({ ...common, entryPoints: ["src/renderer/keychain.ts"], outfile: "dist/renderer/keychain.js", platform: "browser", format: "iife" }),
  cp("src/renderer/index.html", "dist/renderer/index.html"),
  cp("src/renderer/keychain.html", "dist/renderer/keychain.html"),
  cp("src/renderer/styles.css", "dist/renderer/styles.css"),
]);

if (customer) {
  const sites = siteInputs(main.metafile);
  if (sites.length) {
    await rm("dist", { recursive: true, force: true });
    throw new Error(`A customer build holds no site, but dist/main.js took in ${sites.length} (${sites.slice(0, 3).join(", ")}): import none of src/main/sites/ outside its registry`);
  }
}
console.log(`Built the ${mode} app for ${backend.environment}${customer ? ": its sites come from the backend's signed catalog" : ""}`);
