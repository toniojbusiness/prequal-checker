import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { json, jsonBody, route } from "../lib/http.ts";
import { log as defaultLog } from "../lib/log.ts";
import { settleRun } from "../lib/runPayments.ts";
import { REFUND_DETAIL_LENGTH, RUN_ID, runsFromEnvironment } from "../lib/runs.ts";
import { stripeFromEnvironment } from "../lib/stripe.ts";
import type { RunsOptions } from "./runsStart.ts";

/**
 * POST /runs/{runId}/refund {reason, detail} (docs/api-contract.md), behind the account checks
 * (not the session's: a run that failed as another computer took the session is refunded too): the
 * app says a charged run failed to start before its first site. It is refunded in full at once
 * (`start_failed`, the app's words kept as `detail`), its cover gone, so starting it again is a new
 * run; a run whose charge hadn't finished has its payment closed, and is refunded if it went
 * through (runPayments.ts, settleRun). Said again, the same answer. A run whose first site started
 * isn't refunded (409 run_begun); a retry, or a run never charged, has nothing to refund
 * (`refunded` false).
 */
export function refundHandler(accounts: () => Accounts, options: RunsOptions = {}) {
  const now = options.now ?? (() => new Date());
  const log = options.log ?? defaultLog;
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedAccount(
      accounts,
      async ({ event, caller }) => {
        const runId = event.pathParameters?.runId?.toLowerCase();
        if (!runId || !RUN_ID.test(runId)) return json(404, { error: "run_not_found" });
        const body = jsonBody(event);
        const detail = body?.detail;
        if (body?.reason !== "start_failed" || (detail !== undefined && typeof detail !== "string")) {
          return json(400, { error: "bad_request", message: `The body is {"reason": "start_failed", "detail": "<why, in at most ${REFUND_DETAIL_LENGTH} characters>"}` });
        }
        const runs = options.runs ?? runsFromEnvironment();
        const run = await runs.run(caller.userId, runId);
        if (!run) return json(404, { error: "run_not_found" });
        if (run.state === "begun") return json(409, { error: "run_begun" });
        // One line of words, as long as a log line's field may be.
        const words = typeof detail === "string" ? detail.replace(/\s+/g, " ").trim().slice(0, REFUND_DETAIL_LENGTH) : "";
        const settled = await settleRun({ runs, provider: options.provider ?? stripeFromEnvironment(), now, log }, { userId: caller.userId, run, reason: "start_failed", ...(words ? { detail: words } : {}) });
        if (settled.state === "begun") return json(409, { error: "run_begun" });
        return json(200, { run: { id: runId, refunded: settled.state === "refunded", ...(settled.state === "refunded" ? { reason: settled.refundReason ?? null } : {}) } });
      },
      { session: false, now },
    ),
    log,
  );
}

export const handler = refundHandler(accountsFromEnvironment);
