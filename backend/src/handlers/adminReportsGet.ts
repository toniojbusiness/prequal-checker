import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { json, route } from "../lib/http.ts";
import { log as defaultLog } from "../lib/log.ts";
import { REPORT_ID, reportsFromEnvironment } from "../lib/reports.ts";
import { ownerRoute } from "../lib/testers.ts";
import type { AdminReportOptions } from "./adminReportsList.ts";

/**
 * GET /admin/reports/{reportId} (docs/api-contract.md), the owner's alone: a problem report whole,
 * as the bucket keeps it: its note, the app it came from and its logs, as the app scrubbed them.
 */
export function getHandler(accounts: () => Accounts, options: Omit<AdminReportOptions, "people"> = {}) {
  const now = options.now ?? (() => new Date());
  const reports = options.reports ?? reportsFromEnvironment;
  const log = options.log ?? defaultLog;
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    ownerRoute(
      accounts,
      async ({ event }) => {
        const reportId = event.pathParameters?.reportId?.toLowerCase();
        if (!reportId || !REPORT_ID.test(reportId)) return json(404, { error: "report_not_found" });
        const report = await reports().read(reportId);
        if (!report) return json(404, { error: "report_not_found" });
        return json(200, { report });
      },
      { now, log },
    ),
  );
}

export const handler = getHandler(accountsFromEnvironment);
