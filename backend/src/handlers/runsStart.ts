import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { json, jsonBody, type Response, route, timestamp } from "../lib/http.ts";
import { log as defaultLog, type Log } from "../lib/log.ts";
import { type PaymentProvider, PLAN_PRICES_CENTS } from "../lib/payments.ts";
import { METERED_PLAN } from "../lib/plans.ts";
import { CODE, meteredCustomer, RETRY_HOURS, retryOf, RUN_ID, RUN_KINDS, RUN_RECORD_DAYS, type RunAsked, type RunItem, type RunKind, type Runs, runsFromEnvironment, runsIn, usageAfter } from "../lib/runs.ts";
import { stripeFromEnvironment } from "../lib/stripe.ts";

/** What POST /runs is given: the clock, the payment provider and the table's runs. Tests give their own. */
export interface RunsOptions {
  now?: () => Date;
  provider?: PaymentProvider;
  runs?: Runs;
  log?: Log;
}

/** Why a run bills, or doesn't: a new run of a Run account's; part of a billed run (a pass's, or a site's again); or an account not billed by the run. */
type Reason = "new_run" | "retry" | "not_metered";

/**
 * POST /runs {runId, kind, profile, site} (docs/api-contract.md), behind the account checks, from
 * the device that holds the session: the app says a run is starting (runs.ts), and on a OneProfile
 * Run account the backend decides whether it bills. A new run is told to Stripe (its meter, Run's
 * price) and then counted; one a billed run of the last RETRY_HOURS covers (a pass of the same
 * profile, as the app's codes say; or for a site run alone, that site's own) is a retry and bills
 * nothing. The same run id said again (the app trying again after a timeout, or a crash) is the
 * same run, told to Stripe once. Any other account's run bills nothing and writes nothing: Pro, a
 * trial, a tester's or the owner's (`not_metered`).
 *
 * The run is billed before the app starts it: should Stripe not answer, it isn't counted, and the
 * app tries again with the same id or doesn't start it.
 */
export function runsHandler(accounts: () => Accounts, options: RunsOptions = {}) {
  const now = options.now ?? (() => new Date());
  const provider = () => options.provider ?? stripeFromEnvironment();
  const runs = () => options.runs ?? runsFromEnvironment();
  const log = options.log ?? defaultLog;
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedAccount(
      accounts,
      async ({ event, caller, record, status }) => {
        const body = jsonBody(event);
        const runId = body?.runId;
        const kind = body?.kind;
        const profile = body?.profile;
        const site = body?.site;
        const isCode = (value: unknown): value is string => typeof value === "string" && CODE.test(value);
        if (typeof runId !== "string" || !RUN_ID.test(runId) || !RUN_KINDS.includes(kind as RunKind) || !isCode(profile) || (kind === "site" ? !isCode(site) : site !== undefined)) {
          return json(400, { error: "bad_request", message: 'The body is {"runId": "<a UUID>", "kind": "yolo" | "site", "profile": "<the profile\'s code>", "site": "<the site\'s code, for a site run alone>"}: codes of 22 base64url characters' });
        }
        const asked: RunAsked = { kind: kind as RunKind, profile, ...(kind === "site" ? { site: site as string } : {}) };
        const customerId = meteredCustomer(record, status);
        if (!customerId) return answer(runId, false, "not_metered", null);
        const periodEnd = record.subscription?.currentPeriodEnd ?? "";
        const table = runs();
        const at = now();
        const userId = caller.userId;

        // Once for a new run, and again only where another request started or billed it at the same moment.
        for (let round = 0; round < 4; round++) {
          let run = await table.run(userId, runId);
          if (!run) {
            const covers = await table.covering(userId, timestamp(new Date(at.getTime() - RETRY_HOURS * 3_600_000)));
            const of = retryOf(asked, covers, at);
            run = { runId, kind: asked.kind, startedAt: timestamp(at), state: of ? "retry" : "pending", ...(of ? { retryOf: of } : {}), expiresAt: Math.floor(at.getTime() / 1000) + RUN_RECORD_DAYS * 86_400 };
            if ((await table.start(userId, run)) === "conflict") continue;
            log.info("run started", { kind: asked.kind, reason: of ? "retry" : "new_run" });
          }
          if (run.state === "retry") return answer(runId, false, "retry", runsIn(await table.usage(userId), periodEnd));
          if (run.state === "billed") return answer(runId, true, "new_run", runsIn(await table.usage(userId), periodEnd));
          const billed = await bill(table, provider(), log, { userId, customerId, run, asked, periodEnd, at: timestamp(now()) });
          if (billed !== null) return answer(runId, true, "new_run", billed);
        }
        throw new Error("The run's record kept changing under the request");
      },
      { now },
    ),
    log,
  );
}

/**
 * Tells Stripe of the pending run `run` (by its identifier, so twice is once) and records it billed:
 * what it ran (`asked`) covered for RETRY_HOURS and the period's count raised. Resolves to the period's runs,
 * or null where another request recorded it meanwhile (read it again).
 */
async function bill(table: Runs, provider: PaymentProvider, log: Log, { userId, customerId, run, asked, periodEnd, at }: { userId: string; customerId: string; run: RunItem; asked: RunAsked; periodEnd: string; at: string }): Promise<number | null> {
  await provider.recordRun({ customerId, identifier: `${userId}.${run.runId}`, at: run.startedAt });
  const cover = { runId: run.runId, startedAt: run.startedAt, ...asked, expiresAt: Math.floor(Date.parse(run.startedAt) / 1000) + (RETRY_HOURS + 24) * 3600 };
  for (let round = 0; round < 4; round++) {
    const seen = await table.usage(userId);
    const usage = usageAfter(seen, periodEnd, at);
    if ((await table.bill(userId, { runId: run.runId, at, cover, seen, usage })) === "written") {
      log.info("run billed", { kind: run.kind, runs: usage.runs });
      return usage.runs;
    }
    // Billed by another request with the same id, or another run counted first: which, the record says.
    if ((await table.run(userId, run.runId))?.state !== "pending") return null;
  }
  throw new Error("The account's runs kept changing under the request");
}

/** The answer: the run, whether it bills and why, and for a Run account, the period's billed runs and what each costs. */
function answer(id: string, billed: boolean, reason: Reason, runs: number | null): Response {
  return json(200, { run: { id, billed, reason }, usage: runs === null ? null : { runs, centsPerRun: PLAN_PRICES_CENTS[METERED_PLAN] } });
}

export const handler = runsHandler(accountsFromEnvironment);
