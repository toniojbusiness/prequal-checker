import { msg } from "../../shared/i18n";
import type { ApiClient } from "./apiClient";

/** `api`, or why a call that needs the backend can't be made: this build names none. */
export function backendNeeded(api: ApiClient | null): ApiClient {
  if (!api) throw new Error(msg("No backend is configured for this build of the app"));
  return api;
}
