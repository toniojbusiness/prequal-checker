import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { json, route } from "../lib/http.ts";
import { log as defaultLog, type Log } from "../lib/log.ts";
import { type People, peopleFromEnvironment } from "../lib/people.ts";
import { domainsView, type SiteRequests, siteRequestsFromEnvironment } from "../lib/siteRequests.ts";
import { ownerRoute } from "../lib/testers.ts";

/** What the owner's site request routes are given: the clock, the table's site requests, the user pool's accounts and the log. Tests give their own. */
export interface AdminSiteRequestOptions {
  now?: () => Date;
  requests?: () => SiteRequests;
  people?: () => People;
  log?: Log;
}

/**
 * GET /admin/site-requests (docs/api-contract.md), the owner's alone: every site customers asked
 * for, by its domain, with how many accounts asked for it and where it stands (new, planned, added,
 * declined), the domains most asked for first; and each request under its domain, newest first,
 * with the account's email from the user pool (the table keeps none).
 */
export function listHandler(accounts: () => Accounts, options: AdminSiteRequestOptions = {}) {
  const now = options.now ?? (() => new Date());
  const requests = options.requests ?? siteRequestsFromEnvironment;
  const people = options.people ?? (() => peopleFromEnvironment());
  const log = options.log ?? defaultLog;
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    ownerRoute(
      accounts,
      async () => {
        const listed = await requests().list();
        const emails = new Map(listed.requests.length ? (await people().list()).map((person) => [person.userId, person.email] as const) : []);
        return json(200, { domains: domainsView(listed, emails) });
      },
      { now, log },
    ),
  );
}

export const handler = listHandler(accountsFromEnvironment);
