import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { billingPages } from "../lib/billing.ts";
import { json, jsonBody, type Response, route } from "../lib/http.ts";
import { log as defaultLog, type Log } from "../lib/log.ts";
import { type PaymentProvider, PLAN_PRICES_CENTS } from "../lib/payments.ts";
import { RUN_PLAN } from "../lib/plans.ts";
import { runPrice } from "../lib/promotions.ts";
import { type Rewards, rewardsFromEnvironment } from "../lib/rewards.ts";
import { startRun } from "../lib/runPayments.ts";
import { CODE, monthEnd, RUN_ID, RUN_KINDS, type RunAsked, runCustomer, type RunItem, type RunKind, type Runs, runsFromEnvironment, runsIn } from "../lib/runs.ts";
import { fingerprintSecret } from "../lib/computers.ts";
import { claimOf, FINGERPRINT, notClaimed, personOf, profileKeyOf, running } from "../lib/profiles.ts";
import { stripeFromEnvironment } from "../lib/stripe.ts";

/** What the run routes are given: the clock, the payment provider, the table's runs, the pages Stripe's come back to and the fingerprint secret. Tests give their own. */
export interface RunsOptions {
  now?: () => Date;
  /** The fingerprint secret (computers.ts), which a run's person is keyed with. */
  secret?: () => Promise<string>;
  provider?: PaymentProvider;
  runs?: Runs;
  /** The table's promo codes and credits, which a charge takes off. */
  rewards?: Rewards;
  pages?: { success: string; cancel: string };
  log?: Log;
}

/**
 * POST /runs {runId, kind, profile, site, fingerprint} (docs/api-contract.md), behind the account
 * checks, from the device that holds the session: the app says a run is starting (runs.ts), for
 * the person whose fingerprint it sends, which must be one of the account's claimed people (409
 * profile_not_claimed otherwise, on any plan: a profile edited into a person past the plan's can't
 * run), its claim a draft no more (profiles.ts, running). On a OneProfile Run account the backend charges it before the app may start it: $50 for
 * the run's one profile, less what the account's promo code and referral credits take off, never
 * less than $0.50 (promotions.ts, runPrice), on the account's saved card, off-session
 * (runPayments.ts, startRun). A run
 * that a charged run of the last RETRY_HOURS covers (a pass of the same profile as the same person,
 * as the app's codes and the person's claim say; or for a site run alone, that site's own) is a
 * retry, and charged nothing. The same run id said again (the app
 * trying again after a timeout, or after its bank's confirmation) is the same run, charged once.
 *
 * 200 says the run may start (`charged`, with what was charged and what came off it, or a `retry`;
 * `not_charged` for any other account, whose run writes nothing: Pro, a trial, a tester's or the
 * owner's). A run that may not start is 402:
 * its card refused (`payment_declined`, with why in words), no card saved
 * (`payment_method_missing`), or its bank asking the customer to confirm the payment
 * (`payment_needs_authentication`, with Stripe's page for it, after which the same run id starts
 * it); or 409 `run_refunded` / `run_ended` for one settled already.
 */
export function runsHandler(accounts: () => Accounts, options: RunsOptions = {}) {
  const now = options.now ?? (() => new Date());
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
        const fingerprint = body?.fingerprint;
        const isCode = (value: unknown): value is string => typeof value === "string" && CODE.test(value);
        if (typeof runId !== "string" || !RUN_ID.test(runId) || !RUN_KINDS.includes(kind as RunKind) || !isCode(profile) || (kind === "site" ? !isCode(site) : site !== undefined) || typeof fingerprint !== "string" || !FINGERPRINT.test(fingerprint)) {
          return json(400, { error: "bad_request", message: 'The body is {"runId": "<a UUID>", "kind": "yolo" | "site", "profile": "<the profile\'s code>", "site": "<the site\'s code, for a site run alone>", "fingerprint": "<the person\'s, as claimed>"}: codes of 22 base64url characters' });
        }
        const claim = claimOf(record, profileKeyOf(fingerprint, await (options.secret ?? fingerprintSecret)()));
        if (!claim) {
          log.info("run refused", { reason: "profile_not_claimed" });
          return notClaimed();
        }
        await running(accounts(), caller.userId, claim);
        const asked: RunAsked = { kind: kind as RunKind, profile, person: personOf(claim), ...(kind === "site" ? { site: site as string } : {}) };
        const customerId = runCustomer(record, status);
        if (!customerId) return answer(runId, false, "not_charged", null);
        const runs = options.runs ?? runsFromEnvironment();
        const rewards = options.rewards ?? rewardsFromEnvironment();
        const pages = options.pages ?? billingPages();
        const listCents = PLAN_PRICES_CENTS[RUN_PLAN];
        const started = await startRun(
          { runs, provider: options.provider ?? stripeFromEnvironment(), now, log },
          { userId: caller.userId, customerId, runId, asked, listCents, price: async () => runPrice(listCents, await rewards.wallet(caller.userId), now()), pages: { success: pages.success, cancel: pages.cancel } },
        );
        const month = async () => runsIn(await runs.usage(caller.userId), monthEnd(now()));
        switch (started.outcome) {
          case "charged":
            return answer(runId, true, "new_run", await month(), started.run);
          case "retry":
            return answer(runId, false, "retry", await month());
          case "declined":
            return json(402, { error: "payment_declined", code: started.code, declineMessage: started.message });
          case "no_card":
            return json(402, { error: "payment_method_missing" });
          case "needs_authentication":
            return json(402, { error: "payment_needs_authentication", url: started.url, expiresAt: started.expiresAt });
          case "refunded":
            return json(409, { error: "run_refunded", reason: started.reason });
          case "ended":
            return json(409, { error: "run_ended" });
        }
      },
      { now },
    ),
    log,
  );
}

/**
 * The answer: the run, whether it was charged and why (charged, what: Run's price, what its promo
 * code and credits took off, and what was charged), and on a Run account, the month's runs and
 * what each costs.
 */
function answer(id: string, charged: boolean, reason: "new_run" | "retry" | "not_charged", runs: number | null, run?: RunItem): Response {
  const amountCents = run?.amountCents ?? PLAN_PRICES_CENTS[RUN_PLAN];
  const paid = charged ? { amountCents, listCents: run?.listCents ?? amountCents, promotion: run?.promotion ? { code: run.promotion.code, offCents: run.promotion.offCents } : null, creditCents: run?.creditCents ?? 0 } : {};
  return json(200, { run: { id, charged, reason, ...paid }, usage: runs === null ? null : { runs, centsPerRun: PLAN_PRICES_CENTS[RUN_PLAN] } });
}

export const handler = runsHandler(accountsFromEnvironment);
