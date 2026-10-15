import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { json, route } from "../lib/http.ts";
import { log as defaultLog } from "../lib/log.ts";
import { beginRun } from "../lib/runPayments.ts";
import { RUN_ID, runsFromEnvironment } from "../lib/runs.ts";
import type { RunsOptions } from "./runsStart.ts";

/**
 * POST /runs/{runId}/begin (docs/api-contract.md), behind the account checks, from the device that
 * holds the session: the app says the run's first site is starting, which it waits on. The charged
 * run (the run itself, or for a retry the run it is part of) is `begun`, so it is never refunded,
 * and counted in the month's runs (runPayments.ts, beginRun). Said again, the same answer. A run
 * refunded first (409 run_refunded) or not charged (409 run_not_paid) must not go on.
 */
export function beginHandler(accounts: () => Accounts, options: Pick<RunsOptions, "now" | "runs" | "log"> = {}) {
  const now = options.now ?? (() => new Date());
  const log = options.log ?? defaultLog;
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedAccount(
      accounts,
      async ({ event, caller }) => {
        const runId = event.pathParameters?.runId?.toLowerCase();
        if (!runId || !RUN_ID.test(runId)) return json(404, { error: "run_not_found" });
        const begun = await beginRun({ runs: options.runs ?? runsFromEnvironment(), now, log }, { userId: caller.userId, runId });
        switch (begun.outcome) {
          case "begun":
            return json(200, { run: { id: runId, begun: true } });
          case "not_found":
            return json(404, { error: "run_not_found" });
          case "not_paid":
            return json(409, { error: "run_not_paid" });
          case "refunded":
            return json(409, { error: "run_refunded", reason: begun.reason });
        }
      },
      { now },
    ),
    log,
  );
}

export const handler = beginHandler(accountsFromEnvironment);
