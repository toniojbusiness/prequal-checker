import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ENVIRONMENTS, type EnvironmentName } from "../lib/environments.ts";

/**
 * Points the desktop app at a deployed environment: writes its entry in config/backend.json from
 * the stack's outputs (cdk-outputs/<env>.json, as `npm run deploy:<env>` writes them), keeping the
 * other environments' entries. build.mjs puts the entry of the environment it builds for (PQ_ENV)
 * in the app. The outputs are public identifiers, not secrets.
 *
 *   node scripts/appConfig.ts <dev|staging|prod> [outputs file]
 */

export const CONFIG = fileURLToPath(new URL("../../config/backend.json", import.meta.url));

/** An environment's entry in config/backend.json (src/main/api/config.ts reads it). */
export interface Endpoints {
  apiUrl: string;
  region: string;
  userPoolId: string;
  userPoolClientId: string;
  /** Where installers and the update feed are downloaded from (CloudFront): the app's updater reads `<downloadsUrl>/releases/`. */
  downloadsUrl: string;
}

/** `current` (config/backend.json) with `env`'s entry made from `outputs` (a CDK outputs file). */
export function withEnvironment(current: Record<string, unknown>, env: string, outputs: Record<string, Record<string, unknown> | undefined>): Record<string, unknown> {
  if (!(ENVIRONMENTS as readonly string[]).includes(env)) throw new Error(`The environment is one of ${ENVIRONMENTS.join(", ")}, not "${env}"`);
  const stack = outputs[`PrequalChecker-${env as EnvironmentName}`];
  if (!stack) throw new Error(`The outputs have no PrequalChecker-${env} stack`);
  const output = (name: string): string => {
    const value = stack[name];
    if (typeof value !== "string" || !value) throw new Error(`PrequalChecker-${env}'s outputs have no ${name}`);
    return value;
  };
  if (output("Environment") !== env) throw new Error(`PrequalChecker-${env} says it is ${output("Environment")}`);
  const https = (name: string): string => {
    const url = output(name).replace(/\/+$/, "");
    if (!url.startsWith("https://")) throw new Error(`PrequalChecker-${env}'s ${name} isn't https`);
    return url;
  };
  const endpoints: Endpoints = { apiUrl: https("ApiUrl"), region: output("Region"), userPoolId: output("UserPoolId"), userPoolClientId: output("UserPoolClientId"), downloadsUrl: https("DownloadsUrl") };
  return { ...current, [env]: endpoints };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const env = process.argv[2] ?? "";
  const file = process.argv[3] ?? `cdk-outputs/${env}.json`;
  const next = withEnvironment(JSON.parse(readFileSync(CONFIG, "utf8")), env, JSON.parse(readFileSync(file, "utf8")));
  writeFileSync(CONFIG, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`config/backend.json: ${env} is ${(next[env] as Endpoints).apiUrl}`);
}
