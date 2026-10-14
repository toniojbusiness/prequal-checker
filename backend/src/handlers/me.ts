import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { json, route } from "../lib/http.ts";

/**
 * GET /me, behind the API's Cognito JWT authorizer: who the signed-in caller is. API Gateway has
 * already checked the token's signature, issuer, expiry and app client before this runs; it takes
 * only access tokens, as ID tokens are for the app itself. The account's state (its trial,
 * subscription and devices, from DynamoDB) joins it once the app signs in.
 */
export const handler = route<APIGatewayProxyEventV2WithJWTAuthorizer>((event) => {
  const claims = event.requestContext.authorizer?.jwt?.claims ?? {};
  if (claims.token_use !== "access") return json(401, { error: "access_token_required" });
  if (typeof claims.sub !== "string" || !claims.sub) return json(401, { error: "unauthorized" });
  return json(200, { userId: claims.sub });
});
