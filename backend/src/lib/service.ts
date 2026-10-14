/**
 * What the infrastructure tells every function about itself (infra/lib/backend-stack.ts sets
 * them): the environment it runs in and the backend's version. Neither is a secret.
 */
export function service(env: NodeJS.ProcessEnv = process.env): { environment: string; version: string } {
  return { environment: env.APP_ENV ?? "unknown", version: env.SERVICE_VERSION ?? "unknown" };
}
