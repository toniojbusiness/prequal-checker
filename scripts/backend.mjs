import { execFileSync } from "node:child_process";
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

/**
 * The deployed stack of `env`'s outputs (docs/deployment.md, section 5), by name, read with the AWS
 * CLI and the credentials at hand (AWS_PROFILE, or CI's): what the release, legal and catalog
 * scripts upload to.
 */
export function stackOutputs(env) {
  let stacks;
  try {
    stacks = JSON.parse(execFileSync("aws", ["cloudformation", "describe-stacks", "--stack-name", `PrequalChecker-${env}`, "--output", "json"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
  } catch (err) {
    throw new Error(`Couldn't read PrequalChecker-${env}'s outputs (is it deployed, and are AWS credentials at hand?): ${String(err.stderr || err.message).trim()}`);
  }
  return Object.fromEntries((stacks.Stacks[0]?.Outputs ?? []).map((o) => [o.OutputKey, o.OutputValue]));
}
