import type { APIGatewayProxyEventV2, APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";

/** An HTTP API (payload 2.0) event for `routeKey`, as API Gateway sends it. */
export function event(routeKey: string): APIGatewayProxyEventV2 {
  const [method = "GET", rawPath = "/"] = routeKey.split(" ");
  return {
    version: "2.0",
    routeKey,
    rawPath,
    rawQueryString: "",
    headers: { "user-agent": "test" },
    isBase64Encoded: false,
    requestContext: {
      accountId: "anonymous",
      apiId: "api",
      domainName: "api.example.com",
      domainPrefix: "api",
      http: { method, path: rawPath, protocol: "HTTP/1.1", sourceIp: "192.0.2.1", userAgent: "test" },
      requestId: "req-1",
      routeKey,
      stage: "$default",
      time: "13/Oct/2026:12:00:00 +0000",
      timeEpoch: 1_791_892_800_000,
    },
  };
}

/** The same, with the claims API Gateway's JWT authorizer took from the caller's token, and what else the request had. */
export function signedIn(
  routeKey: string,
  claims: Record<string, string | number | boolean | string[]>,
  request: { body?: string; isBase64Encoded?: boolean; headers?: Record<string, string>; sourceIp?: string } = {},
): APIGatewayProxyEventV2WithJWTAuthorizer {
  const base = event(routeKey);
  return {
    ...base,
    headers: { ...base.headers, ...request.headers },
    ...(request.body === undefined ? {} : { body: request.body, isBase64Encoded: request.isBase64Encoded ?? false }),
    requestContext: {
      ...base.requestContext,
      http: { ...base.requestContext.http, ...(request.sourceIp ? { sourceIp: request.sourceIp } : {}) },
      authorizer: { principalId: "", integrationLatency: 0, jwt: { claims, scopes: [] } },
    },
  };
}
