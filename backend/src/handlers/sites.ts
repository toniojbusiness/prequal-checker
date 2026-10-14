import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { type Catalogs, catalogsFromEnvironment, OFFLINE_HOURS } from "../lib/catalog.ts";
import { json, type Response, route, timestamp } from "../lib/http.ts";

/**
 * GET /sites, behind the API's Cognito JWT authorizer and the account checks (docs/api-contract.md):
 * the site catalog published now, for a signed-in account that may use the app, asking from one of
 * its active devices (checkedAccount's default), with a link to
 * download its script for a few minutes and the signed manifest the app checks it with. And the
 * authorization itself: from the server's time now, the app may use its copy of the catalog for
 * OFFLINE_HOURS without reaching the backend again.
 *
 * With `If-None-Match` naming the version published (the app's copy), it answers 304 and nothing
 * to download, the authorization in its headers.
 */
export function sitesHandler(accounts: () => Accounts, catalogs: () => Catalogs, now: () => Date = () => new Date()) {
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedAccount(
      accounts,
      async ({ event }) => {
        const at = now();
        const catalog = await catalogs().current();
        if (!catalog) return json(503, { error: "catalog_unavailable", message: "No site catalog is published yet" });
        const access = { authorizedAt: timestamp(at), offlineUntil: timestamp(new Date(at.getTime() + OFFLINE_HOURS * 3_600_000)) };
        const headers = { etag: `"${catalog.version}"`, "x-authorized-at": access.authorizedAt, "x-offline-until": access.offlineUntil };
        if (matches(event.headers?.["if-none-match"], catalog.version)) {
          return { statusCode: 304, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers } };
        }
        const download = await catalogs().downloadUrl(catalog.version, at);
        const { version, format, builtAt, sha256, size, manifest, signature } = catalog;
        return withHeaders(json(200, { catalog: { version, format, builtAt, sha256, size, manifest, signature, url: download.url, expiresAt: timestamp(download.expiresAt) }, access }), headers);
      },
      { now },
    ),
  );
}

/** Whether an If-None-Match header names `version`'s ETag (or any, `*`): a list, each strong or weak. */
export function matches(header: string | undefined, version: string): boolean {
  if (!header) return false;
  return header.split(",").some((tag) => {
    const trimmed = tag.trim();
    return trimmed === "*" || trimmed.replace(/^W\//, "") === `"${version}"`;
  });
}

function withHeaders(response: Response, headers: Record<string, string>): Response {
  return { ...response, headers: { ...response.headers, ...headers } };
}

export const handler = sitesHandler(accountsFromEnvironment, catalogsFromEnvironment);
