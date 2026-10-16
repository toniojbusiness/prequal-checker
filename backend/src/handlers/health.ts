import type { APIGatewayProxyEventV2 } from "aws-lambda";
import { type MinimumVersion, minimumAppVersion } from "../lib/appVersion.ts";
import { json, route } from "../lib/http.ts";
import { service } from "../lib/service.ts";

/**
 * GET /health, open to anyone: the backend answers. With the environment and version, so the app
 * can tell it reached the backend its build was made for, and the oldest app version the
 * environment serves (`minimumAppVersion`, null for none), so an older app shows it needs an
 * update before it signs in. Never refused for the app's version itself.
 */
export function healthHandler(minimum: MinimumVersion = minimumAppVersion) {
  return route<APIGatewayProxyEventV2>(async () => json(200, { status: "ok", ...service(), minimumAppVersion: await minimum() }), undefined, null);
}

export const handler = healthHandler();
