import { GetParameterCommand, ParameterNotFound, SSMClient } from "@aws-sdk/client-ssm";
import { log as defaultLog, type Log } from "./log.ts";

/**
 * The oldest app version the environment still serves (docs/api-contract.md, "Update required"):
 * an SSM parameter the administrator's script sets (`npm run admin -- --env <env> min-version
 * <x.y.z>`), with no deploy, and absent until one is set, which means no minimum. Every route but
 * GET /health (which says it) and Stripe's webhook refuses an app older than it, or one that sends
 * no version, with 426 update_required: the owner's and testers' too, before the token is looked at.
 */

/** The header the app sends its version in with every request (src/main/api/apiClient.ts). */
export const APP_VERSION_HEADER = "x-app-version";

/** The SSM parameter of an environment's minimum: infra/lib/api.ts grants each routed function its read. */
export function minimumParameterName(env: string): string {
  return `/prequal-checker/${env}/min-app-version`;
}

/** A minimum, as the administrator's script sets one: major.minor.patch, no leading zeros. */
const VERSION = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
/** An app's version, as package.json's: major.minor.patch, and maybe a prerelease after a hyphen. */
const APP_VERSION = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})(-[0-9A-Za-z.-]{1,64})?$/;

export function isVersion(value: unknown): value is string {
  return typeof value === "string" && VERSION.test(value);
}

/**
 * Whether the app's `version` is older than `minimum`: a prerelease of a version is older than it,
 * and a version that isn't one (none sent) is older than any. src/main/api/updateGate.ts compares
 * them as this does.
 */
export function olderThan(version: string | null | undefined, minimum: string): boolean {
  const [a, b] = [APP_VERSION.exec(version ?? ""), APP_VERSION.exec(minimum)];
  if (!b) return false;
  if (!a) return true;
  for (let i = 1; i <= 3; i++) if (Number(a[i]) !== Number(b[i])) return Number(a[i]) < Number(b[i]);
  return !!a[4] && !b[4];
}

/** The environment's minimum app version now, or null for none. */
export type MinimumVersion = () => Promise<string | null>;

/** The part of SSM's client read here. */
export interface ParameterReader {
  send(command: GetParameterCommand): Promise<{ Parameter?: { Value?: string } }>;
}

/** How long a container keeps the minimum it read: a new one applies within this, with no deploy. */
export const MINIMUM_TTL_MS = 60_000;
/** How soon a failed read is tried again. */
const RETRY_MS = 5000;

/**
 * The minimum in the SSM parameter `name` names, kept MINIMUM_TTL_MS a container. No name (a
 * function the infrastructure gave none, as in the tests) or no parameter is no minimum. A read
 * that fails keeps the last one read (none in a new container), logged, and is tried again
 * RETRY_MS on: SSM's trouble never turns every request away.
 */
export function cachedMinimumVersion(name: () => string | undefined, options: { client?: ParameterReader; ttlMs?: number; now?: () => number; log?: Log } = {}): MinimumVersion {
  const ttl = options.ttlMs ?? MINIMUM_TTL_MS;
  const now = options.now ?? Date.now;
  const log = options.log ?? defaultLog;
  let kept: { value: Promise<string | null>; until: number } | undefined;
  let last: string | null = null;
  let client: ParameterReader | undefined;
  const read = async (parameter: string, entry: { until: number }): Promise<string | null> => {
    try {
      const { Parameter } = await (client ??= options.client ?? new SSMClient({})).send(new GetParameterCommand({ Name: parameter }));
      const value = Parameter?.Value?.trim() ?? "";
      if (isVersion(value)) return (last = value);
      log.error("minimum app version unreadable", { parameter });
    } catch (err) {
      if (err instanceof ParameterNotFound || (err as { name?: unknown } | null)?.name === "ParameterNotFound") return (last = null);
      log.error("minimum app version not read", { parameter, error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) });
    }
    entry.until = Math.min(entry.until, now() + RETRY_MS);
    return last;
  };
  return () => {
    const parameter = name();
    if (!parameter) return Promise.resolve(null);
    if (kept && now() < kept.until) return kept.value;
    const entry = { until: now() + ttl, value: Promise.resolve<string | null>(null) };
    entry.value = read(parameter, entry);
    kept = entry;
    return entry.value;
  };
}

/** The minimum of the environment the function runs in, from the parameter the infrastructure names (MIN_APP_VERSION_PARAMETER). */
export const minimumAppVersion: MinimumVersion = cachedMinimumVersion(() => process.env.MIN_APP_VERSION_PARAMETER);
