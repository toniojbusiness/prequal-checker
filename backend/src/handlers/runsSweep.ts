import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { timestamp } from "../lib/http.ts";
import { log as defaultLog } from "../lib/log.ts";
import { creditReferral } from "../lib/referrals.ts";
import { rewardsFromEnvironment } from "../lib/rewards.ts";
import { settleRun } from "../lib/runPayments.ts";
import { REFUND_AFTER_HOURS, type RunState, runsFromEnvironment } from "../lib/runs.ts";
import { stripeFromEnvironment } from "../lib/stripe.ts";
import type { RunsOptions } from "./runsStart.ts";

/** How many runs one sweep settles at most: the rest wait for the next hour's. */
export const SWEEP_BATCH = 100;

/** The states whose money is at stake: the sweep settles those; any other's OPENRUNS item is left over, and deleted. */
const AT_STAKE: ReadonlySet<RunState> = new Set(["charging", "confirming", "paid", "refunding"]);

/**
 * The hourly sweep (an EventBridge schedule, docs/aws-architecture.md): every OneProfile Run run
 * whose money is still at stake REFUND_AFTER_HOURS after it started (the OPENRUNS items, oldest
 * first) is settled (runPayments.ts, settleRun): charged and never begun (the app closed or crashed
 * before the run's first site, and no run started again under its cover) refunded in full, for
 * `never_began`; a charge that never finished closed, and refunded if it went through. A run that
 * couldn't be settled is logged and tried again at the next sweep, which the function's error
 * (after the others) also says.
 *
 * Then every referral whose first payment was kept and whose friend isn't credited yet (the
 * OWEDREFERRALS items: the request that marked it paid couldn't finish) is settled
 * (referrals.ts, creditReferral), the same way.
 */
export function sweepHandler(options: RunsOptions & { batch?: number; accounts?: () => Accounts } = {}) {
  const now = options.now ?? (() => new Date());
  const log = options.log ?? defaultLog;
  return async (): Promise<{ settled: Record<string, number>; failed: number }> => {
    const runs = options.runs ?? runsFromEnvironment();
    const deps = { runs, provider: options.provider ?? stripeFromEnvironment(), now, log };
    const before = timestamp(new Date(now().getTime() - REFUND_AFTER_HOURS * 3_600_000));
    const settled: Record<string, number> = {};
    let failed = 0;
    for (const open of await runs.open(before, options.batch ?? SWEEP_BATCH)) {
      try {
        const run = await runs.run(open.userId, open.runId);
        if (!run || !AT_STAKE.has(run.state)) {
          await runs.forget(open);
          settled.forgotten = (settled.forgotten ?? 0) + 1;
          continue;
        }
        const after = await settleRun(deps, { userId: open.userId, run, reason: "never_began" });
        settled[after.state] = (settled[after.state] ?? 0) + 1;
      } catch (err) {
        failed++;
        log.error("run not settled", { startedAt: open.startedAt, error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) });
      }
    }
    const rewards = options.rewards ?? rewardsFromEnvironment();
    const referrals = { accounts: (options.accounts ?? accountsFromEnvironment)(), rewards, provider: deps.provider, now, log };
    const runsFailed = failed;
    for (const owed of await rewards.owedReferrals(options.batch ?? SWEEP_BATCH)) {
      try {
        const outcome = await creditReferral(referrals, owed.userId);
        // Left over from a referral settled already.
        if (outcome === "none") await rewards.forgetOwed(owed);
        const name = `referral_${outcome.toLowerCase()}`;
        settled[name] = (settled[name] ?? 0) + 1;
      } catch (err) {
        failed++;
        log.error("referral not credited", { paidAt: owed.paidAt, error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) });
      }
    }
    log.info("runs swept", { before, ...settled, failed });
    const some = (n: number, what: string) => (n ? [`${n} ${what}${n === 1 ? "" : "s"}`] : []);
    if (failed) throw new Error(`${[...some(runsFailed, "run"), ...some(failed - runsFailed, "referral")].join(" and ")} couldn't be settled: the next sweep tries again`);
    return { settled, failed };
  };
}

export const handler = sweepHandler();
