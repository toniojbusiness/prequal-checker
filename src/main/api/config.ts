/**
 * Which backend the app talks to (docs/aws-architecture.md): the environment its build was made
 * for, PQ_ENV when it was built (dev by default), and that environment's API, from
 * config/backend.json, which infra/scripts/appConfig.ts writes from the deployed stack's
 * outputs. build.mjs puts that one environment's entry in the bundle, so a build for customers
 * holds prod's alone. None of it is a secret: the URL and Cognito ids are in every copy of the app.
 */

/** build.mjs's `{ environment, endpoints }`; not defined in a bundle build.mjs didn't make (the tests'). */
declare const __PQ_BACKEND__: unknown;

export const BACKEND_ENVIRONMENTS = ["dev", "staging", "prod"] as const;
export type BackendEnvironment = (typeof BACKEND_ENVIRONMENTS)[number];

/** An environment's entry in config/backend.json: its stack's outputs. */
export interface BackendEndpoints {
  /** The API's base URL, without a trailing slash. */
  apiUrl: string;
  region: string;
  userPoolId: string;
  /** The desktop app's Cognito app client: public, with no secret. */
  userPoolClientId: string;
  /**
   * Where installers and the update feed are downloaded from (the stack's CloudFront
   * distribution), without a trailing slash; src/main/updates.ts reads `<downloadsUrl>/releases/`.
   * Absent from an entry written before Phase 7.
   */
  downloadsUrl?: string;
}

export type BackendConfig =
  | ({ state: "configured"; environment: BackendEnvironment } & BackendEndpoints)
  | { state: "unconfigured"; environment: BackendEnvironment | null; reason: string };

/** The backend this build of the app was made for. */
export function builtBackend(): BackendConfig {
  return resolveBackend(typeof __PQ_BACKEND__ === "undefined" ? undefined : __PQ_BACKEND__);
}

const REGION = /^[a-z]{2}(-[a-z]+)+-\d+$/;

/** Whether `url` is this computer: the one place the API may be plain http, as a test's is. */
function loopback(url: URL): boolean {
  return ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
}

/**
 * build.mjs's entry checked: a configured backend, or why there is none (no entry for the
 * environment, or one that isn't what the generator writes). Never throws: without a backend
 * the app works as it always has.
 */
export function resolveBackend(built: unknown): BackendConfig {
  if (!built || typeof built !== "object") return { state: "unconfigured", environment: null, reason: "this build names no backend" };
  const { environment, endpoints } = built as { environment?: unknown; endpoints?: unknown };
  if (!(BACKEND_ENVIRONMENTS as readonly unknown[]).includes(environment)) return { state: "unconfigured", environment: null, reason: `this build names an unknown environment, "${String(environment)}"` };
  const env = environment as BackendEnvironment;
  const unconfigured = (reason: string): BackendConfig => ({ state: "unconfigured", environment: env, reason });
  if (endpoints === null || endpoints === undefined) return unconfigured(`no ${env} backend is deployed yet (config/backend.json)`);
  if (typeof endpoints !== "object") return unconfigured(`config/backend.json's ${env} entry isn't an object`);
  const { apiUrl, region, userPoolId, userPoolClientId, downloadsUrl } = endpoints as Record<string, unknown>;
  /** `value` as a base URL the app may fetch from, or why it can't be one. */
  const baseUrl = (name: string, value: unknown): URL | string => {
    let url: URL;
    try {
      url = new URL(String(value));
    } catch {
      return `config/backend.json's ${env} ${name} isn't a URL`;
    }
    if (!(url.protocol === "https:" || (url.protocol === "http:" && loopback(url))) || url.username || url.password || url.search || url.hash) {
      return `config/backend.json's ${env} ${name} must be https`;
    }
    return url;
  };
  const url = baseUrl("apiUrl", apiUrl);
  if (typeof url === "string") return unconfigured(url);
  const downloads = downloadsUrl === undefined ? undefined : baseUrl("downloadsUrl", downloadsUrl);
  if (typeof downloads === "string") return unconfigured(downloads);
  if (typeof region !== "string" || !REGION.test(region)) return unconfigured(`config/backend.json's ${env} region isn't an AWS region`);
  if (typeof userPoolId !== "string" || !userPoolId.startsWith(`${region}_`) || !/^[\w-]+_[0-9A-Za-z]+$/.test(userPoolId)) return unconfigured(`config/backend.json's ${env} userPoolId isn't a user pool of ${region}`);
  if (typeof userPoolClientId !== "string" || !/^[0-9a-z]{1,128}$/.test(userPoolClientId)) return unconfigured(`config/backend.json's ${env} userPoolClientId isn't an app client id`);
  return { state: "configured", environment: env, apiUrl: url.href.replace(/\/+$/, ""), region, userPoolId, userPoolClientId, ...(downloads ? { downloadsUrl: downloads.href.replace(/\/+$/, "") } : {}) };
}
