import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { json, route } from "../lib/http.ts";
import { log as defaultLog } from "../lib/log.ts";
import { referralPaid } from "../lib/referrals.ts";
import { rewardsFromEnvironment } from "../lib/rewards.ts";
import { beginRun } from "../lib/runPayments.ts";
import { RUN_ID, runsFromEnvironment } from "../lib/runs.ts";
import { stripeFromEnvironment } from "../lib/stripe.ts";
import type { RunsOptions } from "./runsStart.ts";

/**
 * POST /runs/{runId}/begin (docs/api-contract.md), behind the account checks, from the device that
 * holds the session: the app says the run's first site is starting, which it waits on. The charged
 * run (the run itself, or for a retry the run it is part of) is `begun`, so it is never refunded,
 * and counted in the month's runs (runPayments.ts, beginRun). Said again, the same answer. A run
 * refunded first (409 run_refunded) or not charged (409 run_not_paid) must not go on.
 *
 * A run begun is a payment kept: an account that entered a friend's referral code has its first
 * payment marked, and the friend credited (referrals.ts, referralPaid). That never holds the run
 * up: a failure is logged, and the hourly sweep credits the friend later.
 */
export function beginHandler(accounts: () => Accounts, options: Pick<RunsOptions, "now" | "runs" | "rewards" | "provider" | "log"> = {}) {
  const now = options.now ?? (() => new Date());
  const log = options.log ?? defaultLog;
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedAccount(
      accounts,
      async ({ event, caller, record }) => {
        const runId = event.pathParameters?.runId?.toLowerCase();
        if (!runId || !RUN_ID.test(runId)) return json(404, { error: "run_not_found" });
        const begun = await beginRun({ runs: options.runs ?? runsFromEnvironment(), now, log }, { userId: caller.userId, runId });
        switch (begun.outcome) {
          case "begun":
            if (record.referred?.state === "PENDING") {
              try {
                await referralPaid({ accounts: accounts(), rewards: options.rewards ?? rewardsFromEnvironment(), provider: options.provider ?? stripeFromEnvironment(), now, log }, caller.userId, record);
              } catch (err) {
                log.error("referral not credited", { error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) });
              }
            }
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
