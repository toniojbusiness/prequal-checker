import type { APIGatewayProxyStructuredResultV2 } from "aws-lambda";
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

/** What every API Gateway HTTP API event has: enough to say which request a line is about. */
interface Request {
  requestContext: { requestId: string; routeKey: string };
}

/**
 * A route's handler: `work`, with one log line per request (its route, status and time, never its
 * body or headers), and a 500 that says nothing of the cause for an error `work` throws, which is
 * logged instead.
 */
export function route<E extends Request>(work: (event: E) => Response | Promise<Response>, log: Log = defaultLog) {
  return async (event: E): Promise<Response> => {
    const started = Date.now();
    const { requestId, routeKey } = event.requestContext;
    try {
      const response = await work(event);
      log.info("request", { route: routeKey, status: response.statusCode, ms: Date.now() - started, apiRequestId: requestId });
      return response;
    } catch (err) {
      log.error("request failed", { route: routeKey, status: 500, ms: Date.now() - started, apiRequestId: requestId, error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) });
      return json(500, { error: "internal_error" });
    }
  };
}
