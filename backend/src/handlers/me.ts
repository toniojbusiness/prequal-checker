import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { accessOf, limitsOf } from "../lib/accountCheck.ts";
import { type AccountRecord, type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { accountStatus, type TrialRefused } from "../lib/accountState.ts";
import { type Caller, signedIn, signedOutRefusal } from "../lib/caller.ts";
import { computerKeyFromEnvironment } from "../lib/computers.ts";
import { standingOf, swapsLeft } from "../lib/devices.ts";
import { json, route, timestamp } from "../lib/http.ts";
import { log as defaultLog, type Log } from "../lib/log.ts";
import { PLAN_PRICES_CENTS } from "../lib/payments.ts";
import { entitlementsOf, METERED_PLAN, type PlanId, TRIAL_PLAN } from "../lib/plans.ts";
import { newProfileSalt } from "../lib/profiles.ts";
import { meteredCustomer, runsIn } from "../lib/runs.ts";
import { sessionView } from "../lib/session.ts";
import { CURRENT_TERMS, termsOf } from "../lib/terms.ts";

export interface MeOptions {
  /** The server's clock. */
  now?: () => Date;
  /** The TRIALCOMPUTER# key of an app's machine key: the backend's HMAC of it, with its secret (computers.ts). */
  computerKey?: (machineKey: string) => Promise<string>;
  log?: Log;
}

/**
 * GET /me, behind the API's Cognito JWT authorizer: who the signed-in caller is, and their account
 * as the backend works it out now (docs/api-contract.md): the terms, the state and plan, whether
 * the account may use the app and why, its trial and subscription, and what the plan allows. It
 * answers before the terms are accepted, so the app can ask for them.
 *
 * The account's first GET /me with the current terms accepted starts its trial, on the server's
 * clock: once an account, and once a computer (the app's X-Machine-Key), whichever account it is
 * signed in to. With the terms accepted it also says how the asking installation stands as a device
 * (`device`, with X-Installation-Id: REMOVED tells the app it is signed out) and with the account's
 * session (`session`: held here, elsewhere, or by none), and the account's people with the salt
 * their fingerprints are derived with (`profiles`, the salt made the first time).
 *
 * On OneProfile Run, it says the runs billed in the subscription's period so far, and what each
 * costs (`account.usage`, runs.ts), for the Account card's estimate; null on any other plan.
 *
 * It says whether the account is the owner's or a tester's (`account.role`, `account.tester`,
 * roles.ts), from the token's group and the account's own items, never from the app: neither starts
 * a trial, and the owner's has no limits (null).
 */
export function meHandler(accounts: () => Accounts, options: MeOptions = {}) {
  const now = options.now ?? (() => new Date());
  const computerKey = options.computerKey ?? computerKeyFromEnvironment;
  const log = options.log ?? defaultLog;
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    signedIn(async ({ caller }) => {
      const at = now();
      const table = accounts();
      // Each plan's item is read once a request, whether for the trial's length or the answer.
      const plans = new Map<PlanId, Promise<Record<string, unknown>>>();
      const planItem = (plan: PlanId) => plans.get(plan) ?? plans.set(plan, table.plan(plan)).get(plan)!;

      let record = await table.record(caller.userId);
      const signedOut = signedOutRefusal(record.account, caller);
      if (signedOut) return signedOut;
      let trialRefused: TrialRefused | undefined;
      if (trialDue(record, caller)) ({ record, trialRefused } = await startTrial(table, caller, record, at, planItem, computerKey, log));

      const status = accountStatus({ ...record, owner: caller.owner, ...(trialRefused ? { trialRefused } : {}) }, at);
      const entitlements = status.role === "owner" || status.plan ? await limitsOf(status, planItem, record.entitlements) : null;
      const standing = standingOf(record, caller);
      const accepted = record.account?.termsVersion === CURRENT_TERMS;
      const salt = accepted ? (record.account?.profileSalt ?? (await table.profileSalt(caller.userId, newProfileSalt()))) : null;
      const session = sessionView(record, caller, at);
      const usage = meteredCustomer(record, status) ? { runs: runsIn(record.usage, record.subscription?.currentPeriodEnd), centsPerRun: PLAN_PRICES_CENTS[METERED_PLAN] } : null;
      return json(200, {
        userId: caller.userId,
        terms: termsOf(record.account?.termsVersion),
        account: { state: status.state, plan: status.plan, access: accessOf(record, status), trial: status.trial, subscription: status.subscription, usage, role: status.role, tester: status.tester },
        entitlements,
        ...(standing ? { device: { status: standing, swapsLeft: swapsLeft(record.account, entitlements ? entitlements.swapsPer30Days : 0, at).left } } : {}),
        ...(session ? { session } : {}),
        ...(salt ? { profiles: { used: Number(record.account?.activeProfiles ?? 0), max: entitlements ? entitlements.maxProfiles : 0, salt } } : {}),
      });
    }),
    log,
  );
}

/**
 * Whether the account is to get its trial now: the current terms accepted, never a trial or a
 * subscription, not disabled, and neither the owner's nor ever a tester's (whose access isn't a
 * customer's: a grant ended is over, not a trial's start).
 */
function trialDue(record: AccountRecord, caller: Caller): boolean {
  return record.account?.termsVersion === CURRENT_TERMS && !record.account.disabledAt && !record.trial && !record.subscription && !record.tester && !caller.owner;
}

/**
 * Starts the account's trial of TRIAL_PLAN, `trialHours` long from now, on this computer: the
 * record with it, or why there is none (the computer had one, or the app sent no machine key).
 */
async function startTrial(
  table: Accounts,
  caller: Caller,
  record: AccountRecord,
  at: Date,
  planItem: (plan: PlanId) => Promise<Record<string, unknown>>,
  computerKey: (machineKey: string) => Promise<string>,
  log: Log,
): Promise<{ record: AccountRecord; trialRefused?: TrialRefused }> {
  if (!caller.machineKey) {
    log.info("trial not started", { reason: "computer_unidentified" });
    return { record, trialRefused: "computer_unidentified" };
  }
  const hours = entitlementsOf(TRIAL_PLAN, await planItem(TRIAL_PLAN), record.entitlements).trialHours;
  const trial = { plan: TRIAL_PLAN, startedAt: timestamp(at), endsAt: timestamp(new Date(at.getTime() + hours * 3_600_000)), installationId: caller.installationId, computer: await computerKey(caller.machineKey) };
  // A second try only if another request was starting it at the same moment and none is there yet.
  for (let attempt = 0; attempt < 2; attempt++) {
    const outcome = await table.startTrial(caller.userId, trial);
    if (outcome === "started") {
      log.info("trial started", { plan: trial.plan, hours });
      const { installationId, ...started } = trial;
      return { record: { ...record, trial: { ...started, ...(installationId ? { installationId } : {}) } } };
    }
    if (outcome === "computer_used") {
      log.info("trial not started", { reason: "trial_used_on_this_computer" });
      return { record, trialRefused: "trial_used_on_this_computer" };
    }
    record = await table.record(caller.userId);
    if (record.trial || record.subscription) return { record };
  }
  return { record };
}

export const handler = meHandler(accountsFromEnvironment);
