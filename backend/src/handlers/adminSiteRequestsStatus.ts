import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { json, jsonBody, route, timestamp } from "../lib/http.ts";
import { log as defaultLog } from "../lib/log.ts";
import { domainParameter, SITE_REQUEST_STATUSES, siteRequestsFromEnvironment, statusOf } from "../lib/siteRequests.ts";
import { ownerRoute } from "../lib/testers.ts";
import type { AdminSiteRequestOptions } from "./adminSiteRequestsList.ts";

/**
 * POST /admin/site-requests/{domain} {status} (docs/api-contract.md), the owner's alone: marks a
 * domain customers asked for new, planned, added or declined. The accounts that asked aren't told:
 * the status is the owner's own record of what they decided.
 */
export function statusHandler(accounts: () => Accounts, options: Omit<AdminSiteRequestOptions, "people"> = {}) {
  const now = options.now ?? (() => new Date());
  const requests = options.requests ?? siteRequestsFromEnvironment;
  const log = options.log ?? defaultLog;
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    ownerRoute(
      accounts,
      async ({ event, caller }) => {
        const domain = domainParameter(event.pathParameters?.domain);
        if (!domain) return json(404, { error: "site_request_not_found" });
        const status = statusOf(jsonBody(event)?.status);
        if (!status) return json(400, { error: "bad_request", message: `The body is {"status": ${SITE_REQUEST_STATUSES.map((s) => `"${s}"`).join(" | ")}}` });
        const changed = await requests().setStatus(domain, { status, at: timestamp(now()), by: caller.userId });
        if (!changed) return json(404, { error: "site_request_not_found" });
        log.info("site request status set", { status });
        return json(200, { domain: { domain: changed.domain, name: changed.name, status: changed.status, count: changed.count, firstAt: changed.firstAt, lastAt: changed.lastAt, statusChangedAt: changed.statusChangedAt ?? null } });
      },
      { now, log },
    ),
  );
}

export const handler = statusHandler(accountsFromEnvironment);
