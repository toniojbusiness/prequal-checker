import { execFileSync } from "node:child_process";
import { createPublicKey } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ENVIRONMENTS, type EnvironmentName } from "../lib/environments.ts";

/**
 * Points the desktop app at a deployed environment: writes its entry in config/backend.json from
 * the stack's outputs (cdk-outputs/<env>.json, as `npm run deploy:<env>` writes them) and its
 * catalog key's public key (read with the AWS CLI, as no output can carry it), keeping the other
 * environments' entries. build.mjs puts the entry of the environment it builds for (PQ_ENV) in the
 * app. The outputs and the public key are public identifiers, not secrets.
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
  /** The site catalog key's public key (base64 DER, SubjectPublicKeyInfo), which the app checks every catalog's signature with. */
  catalogPublicKey: string;
}

/** `key` (base64 DER) if it is an ECDSA P-256 public key, as the catalog key's is (lib/sites.ts); throws otherwise. */
export function catalogPublicKey(key: string): string {
  let curve: string | undefined;
  try {
    curve = createPublicKey({ key: Buffer.from(key, "base64"), format: "der", type: "spki" }).asymmetricKeyDetails?.namedCurve;
  } catch {
    curve = undefined;
  }
  if (curve !== "prime256v1") throw new Error("The catalog key's public key isn't an ECDSA P-256 key");
  return key;
}

/** The public key of the KMS key `keyArn`, read with the AWS CLI and the credentials at hand. */
export function publicKeyOf(keyArn: string): string {
  try {
    return execFileSync("aws", ["kms", "get-public-key", "--key-id", keyArn, "--query", "PublicKey", "--output", "text"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  } catch (err) {
    throw new Error(`Couldn't read the catalog key's public key: ${String((err as { stderr?: string }).stderr || (err as Error).message).trim()}`);
  }
}

/** `current` (config/backend.json) with `env`'s entry made from `outputs` (a CDK outputs file) and the public key of its CatalogKeyArn (publicKeyOf). */
export function withEnvironment(current: Record<string, unknown>, env: string, outputs: Record<string, Record<string, unknown> | undefined>, publicKey: (keyArn: string) => string = publicKeyOf): Record<string, unknown> {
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
  const endpoints: Endpoints = {
    apiUrl: https("ApiUrl"),
    region: output("Region"),
    userPoolId: output("UserPoolId"),
    userPoolClientId: output("UserPoolClientId"),
    downloadsUrl: https("DownloadsUrl"),
    catalogPublicKey: catalogPublicKey(publicKey(output("CatalogKeyArn"))),
  };
  return { ...current, [env]: endpoints };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const env = process.argv[2] ?? "";
  const file = process.argv[3] ?? `cdk-outputs/${env}.json`;
  const next = withEnvironment(JSON.parse(readFileSync(CONFIG, "utf8")), env, JSON.parse(readFileSync(file, "utf8")));
  writeFileSync(CONFIG, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`config/backend.json: ${env} is ${(next[env] as Endpoints).apiUrl}`);
}
