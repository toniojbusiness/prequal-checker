import { build } from "esbuild";
import { readdirSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";

// Every handler in src/handlers on its own, for its own Lambda function: dist/<name>/index.mjs.
// infra/lib/backend-stack.ts deploys each folder as its function's code.
const handlers = readdirSync("src/handlers").filter((name) => name.endsWith(".ts")).map((name) => path.basename(name, ".ts"));

await rm("dist", { recursive: true, force: true });
await Promise.all(
  handlers.map((name) =>
    build({
      entryPoints: [`src/handlers/${name}.ts`],
      outfile: `dist/${name}/index.mjs`,
      bundle: true,
      platform: "node",
      format: "esm",
      // Lambda's nodejs24.x runtime.
      target: "node24",
      // The AWS SDK, bundled in, requires Node's own modules (node:https) as it runs: an ES module has
      // no require of its own, so it is given one.
      banner: { js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);' },
      minify: true,
      sourcemap: true,
      sourcesContent: false,
      logLevel: "warning",
    }),
  ),
);
