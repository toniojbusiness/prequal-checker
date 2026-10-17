import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { json, route } from "../lib/http.ts";
import { log as defaultLog, type Log } from "../lib/log.ts";
import { type People, peopleFromEnvironment } from "../lib/people.ts";
import { type Reports, reportsFromEnvironment, reportsView } from "../lib/reports.ts";
import { ownerRoute } from "../lib/testers.ts";

/** How many reports the owner's list holds: the newest. */
export const LISTED_REPORTS = 200;

/** What the owner's report routes are given: the clock, the reports, the user pool's accounts and the log. Tests give their own. */
export interface AdminReportOptions {
  now?: () => Date;
  reports?: () => Reports;
  people?: () => People;
  log?: Log;
}

/**
 * GET /admin/reports (docs/api-contract.md), the owner's alone: the newest LISTED_REPORTS problem
 * reports, newest first, each with its account's email from the user pool (the table keeps none;
 * null for one sent signed out), the app's version, environment and platform, its time and note,
 * and its logs' names. The whole report is GET /admin/reports/{reportId}'s.
 */
export function listHandler(accounts: () => Accounts, options: AdminReportOptions = {}) {
  const now = options.now ?? (() => new Date());
  const reports = options.reports ?? reportsFromEnvironment;
  const people = options.people ?? (() => peopleFromEnvironment());
  const log = options.log ?? defaultLog;
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    ownerRoute(
      accounts,
      async () => {
        const items = await reports().list(LISTED_REPORTS);
        const emails = new Map(items.some((item) => item.userId) ? (await people().list()).map((person) => [person.userId, person.email] as const) : []);
        return json(200, { reports: reportsView(items, emails) });
      },
      { now, log },
    ),
  );
}

export const handler = listHandler(accountsFromEnvironment);
