import type { BackendStatus } from "../../shared/types";
import { type ApiClient, ApiError } from "./apiClient";
import type { BackendConfig } from "./config";
import type { Health } from "./contract";

/**
 * Whether the backend answers, for the sidebar's status line: never a URL or a token. Its answer's
 * minimum app version is told on (`minimum`: the update gate, updateGate.ts), null for none.
 */
export class StatusService {
  constructor(
    private readonly config: BackendConfig,
    private readonly api: ApiClient | null,
    private readonly minimum: (version: string | null) => void = () => undefined,
  ) {}

  /** Whether the backend answers GET /health as the environment this build was made for. */
  async check(): Promise<BackendStatus> {
    const { config, api } = this;
    const { environment } = config;
    if (config.state === "unconfigured" || !api) return { environment, state: "unconfigured", detail: config.state === "unconfigured" ? config.reason : "" };
    try {
      const health = await api.get<Partial<Health> | undefined>("/health", { timeoutMs: 5000, retries: 1 });
      if (health?.status !== "ok") return { environment, state: "offline", detail: "GET /health didn't answer ok" };
      if (health.environment !== environment) return { environment, state: "mismatch", detail: `the API answers as ${typeof health.environment === "string" ? health.environment : "no environment"}, not ${environment}` };
      // A backend from before it says nothing of a minimum: what was known stands.
      if ("minimumAppVersion" in health) this.minimum(typeof health.minimumAppVersion === "string" ? health.minimumAppVersion : null);
      return { environment, state: "online", ...(typeof health.version === "string" ? { version: health.version } : {}) };
    } catch (err) {
      return { environment, state: "offline", detail: err instanceof ApiError ? err.message : "GET /health failed" };
    }
  }
}
