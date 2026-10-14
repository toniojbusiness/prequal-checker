import { readFileSync } from "node:fs";

/** The environments the app can be built for. */
export const ENVIRONMENTS = ["dev", "staging", "prod"];

/**
 * What build.mjs puts in the app as __PQ_BACKEND__ (src/main/api/config.ts): the environment it is
 * built for (PQ_ENV, dev by default) and that environment's entry in config/backend.json, null
 * where none is deployed yet. The other environments' entries stay out of the app.
 */
export function backendFor(env = process.env.PQ_ENV || "dev", file = "config/backend.json") {
  if (!ENVIRONMENTS.includes(env)) throw new Error(`PQ_ENV is one of ${ENVIRONMENTS.join(", ")}, not "${env}"`);
  const all = JSON.parse(readFileSync(file, "utf8"));
  return { environment: env, endpoints: all[env] ?? null };
}
