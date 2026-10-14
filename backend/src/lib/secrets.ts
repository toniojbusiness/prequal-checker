import { GetSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";
import type { SecretReader } from "./computers.ts";

/** How long a container keeps a secret it read: a rolled one (docs/deployment.md) is used within this, with no deploy. */
export const SECRET_TTL_MS = 5 * 60_000;

/**
 * A secret in Secrets Manager, read at run time by the function the infrastructure grants it to
 * (never in the code, the repository or the app), kept for SECRET_TTL_MS a container and read again
 * after that or after a failed read. `id` gives its ARN or name, as the infrastructure set it;
 * `what` names it in errors.
 */
export function cachedSecret(id: () => string | undefined, what: string, options: { client?: SecretReader; ttlMs?: number; now?: () => number } = {}): () => Promise<string> {
  const ttl = options.ttlMs ?? SECRET_TTL_MS;
  const now = options.now ?? Date.now;
  let kept: { value: Promise<string>; at: number } | undefined;
  return () => {
    if (kept && now() - kept.at < ttl) return kept.value;
    const value = (async () => {
      const secretId = id();
      if (!secretId) throw new Error(`${what} isn't named: the infrastructure gives its ARN or name to the functions that read it`);
      const { SecretString } = await (options.client ?? new SecretsManagerClient({})).send(new GetSecretValueCommand({ SecretId: secretId }));
      if (!SecretString) throw new Error(`${what} is empty`);
      return SecretString;
    })();
    kept = { value, at: now() };
    value.catch(() => {
      if (kept?.value === value) kept = undefined;
    });
    return value;
  };
}
