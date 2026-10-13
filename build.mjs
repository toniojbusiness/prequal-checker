import { build } from "esbuild";
import { cp, mkdir, rm } from "node:fs/promises";
import { checkSites } from "./scripts/check-sites.mjs";
import { writeSites } from "./scripts/sites.mjs";

// The site registry first: src/main/sites.generated.ts, then the rules every site file must meet.
writeSites();
await checkSites();

await rm("dist", { recursive: true, force: true });
await mkdir("dist/renderer", { recursive: true });

const common = { bundle: true, sourcemap: true, target: "es2023", logLevel: "warning" };

await Promise.all([
  build({ ...common, entryPoints: ["src/main/main.ts"], outfile: "dist/main.js", platform: "node", format: "cjs", external: ["electron"] }),
  // Every site on its own, for a spool runner of another checkout to load (src/main/siteBundles.ts).
  build({ ...common, entryPoints: ["src/main/sites.generated.ts"], outfile: "dist/sites.js", platform: "node", format: "cjs", external: ["electron"] }),
  build({ ...common, entryPoints: ["src/preload/preload.ts"], outfile: "dist/preload.js", platform: "node", format: "cjs", external: ["electron"] }),
  build({ ...common, entryPoints: ["src/renderer/renderer.ts"], outfile: "dist/renderer/renderer.js", platform: "browser", format: "iife" }),
  cp("src/renderer/index.html", "dist/renderer/index.html"),
  cp("src/renderer/styles.css", "dist/renderer/styles.css"),
]);
