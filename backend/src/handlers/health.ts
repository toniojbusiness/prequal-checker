import type { APIGatewayProxyEventV2 } from "aws-lambda";
import { json, route } from "../lib/http.ts";
import { service } from "../lib/service.ts";

/**
 * GET /health, open to anyone: the backend answers. With the environment and version, so the app
 * can tell it reached the backend its build was made for.
 */
export const handler = route<APIGatewayProxyEventV2>(() => json(200, { status: "ok", ...service() }));
