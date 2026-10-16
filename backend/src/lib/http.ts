import type { APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { APP_VERSION_HEADER, type MinimumVersion, minimumAppVersion, olderThan } from "./appVersion.ts";
import { log as defaultLog, type Log } from "./log.ts";

export type Response = APIGatewayProxyStructuredResultV2 & { statusCode: number };

/** A JSON response. Never cached: every answer is about the moment it was asked. */
export function json(statusCode: number, body: unknown): Response {
  return {
    statusCode,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
    body: JSON.stringify(body),
  };
}

/** A request's JSON body, if it has one that is a JSON object; undefined otherwise. */
export function jsonBody(event: { body?: string; isBase64Encoded?: boolean }): Record<string, unknown> | undefined {
  if (!event.body) return undefined;
  try {
    const value: unknown = JSON.parse(event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body);
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

/** Whether `value` is a time as the API takes them: ISO 8601 in UTC (2026-11-14T00:00:00Z), to the minute or finer. */
export function isTime(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?Z$/.test(value) && !Number.isNaN(Date.parse(value));
}

/** The server's time as the API writes times: ISO 8601 in UTC, to the second. */
export function timestamp(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** What every API Gateway HTTP API event has: enough to say which request a line is about, and the app's version header. */
interface Request {
  requestContext: { requestId: string; routeKey: string };
  headers?: Record<string, string | undefined>;
}

/** 426 update_required: the app is older than the environment's minimum (appVersion.ts), which it is told. */
export function updateRequired(minimum: string): Response {
  return json(426, { error: "update_required", minimumVersion: minimum, message: `This version of OneProfile is out of date: update to ${minimum} or later to keep using it` });
}

/**
 * A route's handler: `work`, with one log line per request (its route, status and time, never its
 * body or headers), and a 500 that says nothing of the cause for an error `work` throws, which is
 * logged instead. Before `work`, an app older than the environment's minimum (`minimum`,
 * appVersion.ts) is refused 426 update_required; null for a route the app doesn't call (Stripe's
 * webhook) or that must always answer (GET /health).
 */
export function route<E extends Request>(work: (event: E) => Response | Promise<Response>, log: Log = defaultLog, minimum: MinimumVersion | null = minimumAppVersion) {
  return async (event: E): Promise<Response> => {
    const started = Date.now();
    const { requestId, routeKey } = event.requestContext;
    try {
      const oldest = minimum ? await minimum() : null;
      const response = oldest && olderThan(event.headers?.[APP_VERSION_HEADER], oldest) ? updateRequired(oldest) : await work(event);
      log.info("request", { route: routeKey, status: response.statusCode, ms: Date.now() - started, apiRequestId: requestId });
      return response;
    } catch (err) {
      log.error("request failed", { route: routeKey, status: 500, ms: Date.now() - started, apiRequestId: requestId, error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) });
      return json(500, { error: "internal_error" });
    }
  };
}
