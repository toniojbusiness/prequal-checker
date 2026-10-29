import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { randomUUID } from "node:crypto";
import { callerOf, networkOf } from "../lib/caller.ts";
import { json, jsonBody, route, timestamp } from "../lib/http.ts";
import { log as defaultLog, type Log } from "../lib/log.ts";
import { type Limit, LOG_COUNT, nextDayAt, NOTE_LENGTH, REPORT_BYTES, REPORT_LIMITS, reportOf, type ReportItem, type Reports, reportsFromEnvironment, type StoredReport } from "../lib/reports.ts";
import { OUTCOMES_ROUTE, outcomesHandler } from "../lib/siteOutcomeRoutes.ts";

/** What the route is given: the clock, the reports, the environment's name and the log. Tests give their own. */
export interface ReportOptions {
  now?: () => Date;
  reports?: () => Reports;
  /** The environment the backend is: APP_ENV, which the infrastructure sets. */
  environment?: string | null;
  log?: Log;
}

/** The signed-out route: the open one, for an app with no account signed in. */
export const SIGNED_OUT_ROUTE = "POST /reports/signed-out";

/**
 * POST /reports and POST /reports/signed-out {note, app, logs, installationId} (docs/api-contract.md):
 * a problem reported from the app (reports.ts), from any screen, so from any app version (no 426),
 * with no account checks: the sign-in screen's, an expired account's, the Update required screen's.
 * POST /reports takes the access token, and counts against the account and its installation;
 * POST /reports/signed-out is open, takes the installation's id in the body, and counts against
 * the installation, its network and everyone signed out. Up to REPORT_BYTES (413 report_too_large),
 * a few a day (429 reports_limit). The report goes in the bucket, its index item in the table. Its
 * note and logs are written nowhere else: never to the log.
 */
export function createHandler(options: ReportOptions = {}) {
  const now = options.now ?? (() => new Date());
  const reports = options.reports ?? reportsFromEnvironment;
  const environment = options.environment === undefined ? (process.env.APP_ENV ?? null) : options.environment;
  const log = options.log ?? defaultLog;
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    async (event) => {
      const signedOut = event.requestContext.routeKey === SIGNED_OUT_ROUTE;
      const caller = signedOut ? null : callerOf(event);
      if (caller && "statusCode" in caller) return caller;
      const size = event.body ? (event.isBase64Encoded ? Math.floor((event.body.length * 3) / 4) : Buffer.byteLength(event.body)) : 0;
      if (size > REPORT_BYTES) return json(413, { error: "report_too_large", maxBytes: REPORT_BYTES, message: `A report may be up to ${REPORT_BYTES / 1024} KB` });
      const asked = reportOf(jsonBody(event));
      if (!asked) return json(400, { error: "bad_request", message: `The body is {"note": "<optional, up to ${NOTE_LENGTH} characters>", "app": {"version", "platform", "environment", "build", "arch", "os"}, "logs": [<up to ${LOG_COUNT} {"name": "<file>.log", "text", "truncated"}>], "installationId": "<the installation's UUID>"}` });
      const installationId = caller?.installationId ?? asked.installationId;
      // Signed out, the installation is all that tells one sender from another.
      if (signedOut && !installationId) return json(400, { error: "bad_request", message: "A report sent signed out names its installation (installationId)" });
      const network = networkOf(event.requestContext.http?.sourceIp);
      const limits: Limit[] = caller
        ? [{ kind: "account", id: caller.userId }, ...(installationId ? [{ kind: "installation" as const, id: installationId }] : [])]
        : [{ kind: "installation", id: installationId! }, ...(network ? [{ kind: "network" as const, id: network }] : []), { kind: "signed-out", id: "all" }];
      const at = now();
      const stamp = timestamp(at);
      const reportId = randomUUID();
      const report: StoredReport = { reportId, at: stamp, received: environment, userId: caller?.userId ?? null, ...asked, installationId };
      const body = JSON.stringify(report);
      const item: ReportItem = {
        reportId,
        at: stamp,
        userId: report.userId,
        installationId,
        version: asked.app.version,
        environment: asked.app.environment,
        platform: asked.app.platform,
        os: asked.app.os,
        note: asked.note,
        bytes: Buffer.byteLength(body),
        logs: asked.logs.map((entry) => entry.name),
      };
      const table = reports();
      const outcome = await table.record(item, limits, at);
      if (outcome !== "written") {
        log.info("reports limit reached", { limit: outcome.limit, signedIn: !!caller });
        return json(429, { error: "reports_limit", limit: outcome.limit, perDay: REPORT_LIMITS[outcome.limit], nextReportAt: nextDayAt(at), message: "That's the most problem reports for today: try again tomorrow" });
      }
      try {
        await table.store(report, body);
      } catch (err) {
        await table.unrecord(item).catch(() => undefined);
        throw err;
      }
      log.info("problem reported", { signedIn: !!caller, logs: item.logs.length, bytes: item.bytes });
      return json(201, { report: { reportId, at: stamp } });
    },
    log,
    // Any version's: the Update required screen reports too.
    null,
  );
}

/** This function serves POST /site-outcomes too (siteOutcomeRoutes.ts), with the table's updates both need, and the account's terms it reads. */
const reports = createHandler();
const outcomes = outcomesHandler();
export const handler = (event: APIGatewayProxyEventV2WithJWTAuthorizer) => (event.requestContext.routeKey === OUTCOMES_ROUTE ? outcomes(event) : reports(event));
