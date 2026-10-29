import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { accessOf, limitsOf } from "../lib/accountCheck.ts";
import { accountEmailHandler } from "../lib/accountEmail.ts";
import { type AccountRecord, type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { accountStatus, type TrialRefused } from "../lib/accountState.ts";
import { withDiscount } from "../lib/billing.ts";
import { type Caller, signedIn, signedOutRefusal } from "../lib/caller.ts";
import { computerKeyFromEnvironment } from "../lib/computers.ts";
import { standingOf, swapsLeft } from "../lib/devices.ts";
import { json, route, timestamp } from "../lib/http.ts";
import { log as defaultLog, type Log } from "../lib/log.ts";
import { type PaymentProvider, PLAN_PRICES_CENTS } from "../lib/payments.ts";
import { type Limits, type PlanId, RUN_PLAN, TRIAL_PLAN, TRIAL_SIGNUPS } from "../lib/plans.ts";
import { newProfileSalt, personSwapsLeft } from "../lib/profiles.ts";
import { accountPromotionView, activePromotion } from "../lib/promotions.ts";
import { computersOf, newReferralCode, referralView } from "../lib/referrals.ts";
import { chargedIn, monthEnd, runCustomer, runsIn } from "../lib/runs.ts";
import { severalSessions, sessionView } from "../lib/session.ts";
import { stripeFromEnvironment } from "../lib/stripe.ts";
import { type Subscriptions, subscriptionsFromEnvironment } from "../lib/subscriptions.ts";
import { CURRENT_TERMS, termsOf } from "../lib/terms.ts";

export interface MeOptions {
  /** The server's clock. */
  now?: () => Date;
  /** The TRIALCOMPUTER# key of an app's machine key: the backend's HMAC of it, with its secret (computers.ts). */
  computerKey?: (machineKey: string) => Promise<string>;
  /** Makes a new referral code: newReferralCode's, or a test's. */
  newCode?: () => string;
  /** The payment provider and the table's subscriptions, for the discount of a subscription written before discounts were (withDiscount). */
  provider?: PaymentProvider;
  subscriptions?: Subscriptions;
  log?: Log;
}

/**
 * GET /me, behind the API's Cognito JWT authorizer: who the signed-in caller is, and their account
 * as the backend works it out now (docs/api-contract.md): the terms, the state and plan, whether
 * the account may use the app and why, its trial and subscription, and what the plan allows. It
 * answers before the terms are accepted, so the app can ask for them.
 *
 * The account's first GET /me with the current terms accepted starts its trial of TRIAL_SIGNUPS
 * sign-ups (plans.ts): once an account, and once a computer (the app's X-Machine-Key), whichever
 * account it is signed in to. With the terms accepted it also says how the asking installation stands as a device
 * (`device`, with X-Installation-Id: REMOVED tells the app it is signed out) and with the account's
 * session (`session`: held here, elsewhere, or by none), and the account's people with the salt
 * their fingerprints are derived with (`profiles`, the salt made the first time).
 *
 * On OneProfile Run, it says the runs charged this month (UTC) that started, and what each costs
 * (`account.usage`, runs.ts), for the Account card; null on any other plan.
 *
 * It says whether the account is the owner's or a tester's (`account.role`, `account.tester`,
 * roles.ts), from the token's group and the account's own items, never from the app: neither starts
 * a trial, and the owner's has no limits (null). And the owner's invitation to OneProfile Business
 * (`account.business`, business.ts), which starts no trial either: its price, and how it stands. A
 * Business account's computers each hold a session of their own (`session` HELD on any active one).
 *
 * With the terms accepted, it says the account's referral code (made the first time) and link,
 * the credits its referrals earned and what is left of them, and the friend's code it entered
 * (`account.referral`, referrals.ts; null for the owner's); and the promo code its OneProfile Run
 * runs are charged with (`account.promotion`, promotions.ts). It records the computer the app
 * asks from (its machine key, keyed as a trial's is), which a referral between two accounts on it
 * is refused for.
 *
 * An active Stripe subscription written before discounts were has its discount read from Stripe
 * once (nothing changed there) and filled in on its item (billing.ts, withDiscount), so the Account
 * card says a discount given before the release from the first GET /me after it.
 */
export function meHandler(accounts: () => Accounts, options: MeOptions = {}) {
  const now = options.now ?? (() => new Date());
  const keyOf = options.computerKey ?? computerKeyFromEnvironment;
  const log = options.log ?? defaultLog;
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    signedIn(async ({ caller }) => {
      const at = now();
      const table = accounts();
      // Each plan's item is read once a request.
      const plans = new Map<PlanId, Promise<Record<string, unknown>>>();
      const planItem = (plan: PlanId) => plans.get(plan) ?? plans.set(plan, table.plan(plan)).get(plan)!;

      let record = await table.record(caller.userId);
      const signedOut = signedOutRefusal(record.account, caller);
      if (signedOut) return signedOut;
      // The computer's key, made once a request: for the trial, and the referrals' check.
      let computer: Promise<string> | undefined;
      const computerKey = (machineKey: string) => (computer ??= keyOf(machineKey));
      let trialRefused: TrialRefused | undefined;
      if (trialDue(record, caller)) ({ record, trialRefused } = await startTrial(table, caller, record, at, computerKey, log));
      record = { ...record, subscription: await withDiscount(caller.userId, record.subscription, { provider: () => options.provider ?? stripeFromEnvironment(), subscriptions: () => options.subscriptions ?? subscriptionsFromEnvironment(), log }) };

      const status = accountStatus({ ...record, owner: caller.owner, ...(trialRefused ? { trialRefused } : {}) }, at);
      const entitlements = status.role === "owner" || status.plan ? await limitsOf(status, planItem, record.entitlements) : null;
      const standing = standingOf(record, caller);
      const accepted = record.account?.termsVersion === CURRENT_TERMS;
      const salt = accepted ? (record.account?.profileSalt ?? (await table.profileSalt(caller.userId, newProfileSalt()))) : null;
      const session = sessionView(record, caller, at, severalSessions(status) && standing === "ACTIVE");
      const usage = runCustomer(record, status) ? { runs: runsIn(record.usage, monthEnd(at)), centsPerRun: PLAN_PRICES_CENTS[RUN_PLAN], chargedCents: chargedIn(record.usage, monthEnd(at)) } : null;
      if (accepted && caller.machineKey) {
        const key = await computerKey(caller.machineKey);
        if (!computersOf({ account: record.account, trial: null }).has(key)) await table.recordComputer(caller.userId, key);
      }
      const referral = accepted && status.role !== "owner" ? referralView(record, record.account?.referralCode ?? (await referralCode(table, caller.userId, options.newCode ?? newReferralCode, at, log))) : null;
      return json(200, {
        userId: caller.userId,
        terms: termsOf(record.account?.termsVersion),
        account: {
          state: status.state,
          plan: status.plan,
          access: accessOf(record, status),
          trial: status.trial,
          subscription: status.subscription,
          usage,
          role: status.role,
          tester: status.tester,
          business: status.business,
          referral,
          promotion: accepted ? accountPromotionView(activePromotion(record.promotions, at)) : null,
        },
        entitlements,
        ...(standing ? { device: { status: standing, swapsLeft: swapsLeft(record.account, entitlements ? entitlements.swapsPer30Days : 0, at).left } } : {}),
        ...(session ? { session } : {}),
        ...(salt ? { profiles: { used: Number(record.account?.activeProfiles ?? 0), max: entitlements ? entitlements.maxProfiles : 0, salt, ...personSwaps(record, entitlements, at) } } : {}),
      });
    }),
    log,
  );
}

/** The account's referral code, made now (`newCode`), another where one made is another account's: null where none could be. */
async function referralCode(table: Accounts, userId: string, newCode: () => string, at: Date, log: Log): Promise<string | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const made = newCode();
    const code = await table.assignReferralCode(userId, made, timestamp(at));
    if (code !== "taken") {
      if (code === made) log.info("referral code made");
      return code;
    }
  }
  return null;
}

/** The person swaps (POST /profiles/claim `swap`) the account has left in 30 days, of how many, and when the next frees up with none left: null with no limit (the owner's). */
function personSwaps(record: AccountRecord, entitlements: Limits | null, at: Date) {
  const allowed = entitlements ? entitlements.swapsPer30Days : 0;
  const { left, nextSwapAt } = personSwapsLeft(record.account, allowed, at);
  return { swapsPer30Days: allowed, swapsLeft: left, nextSwapAt };
}

/**
 * Whether the account is to get its trial now: the current terms accepted, never a trial or a
 * subscription, not disabled, and neither the owner's nor ever a tester's (whose access isn't a
 * customer's: a grant ended is over, not a trial's start), nor ever invited to OneProfile Business
 * (whose checkout is all it is offered).
 */
function trialDue(record: AccountRecord, caller: Caller): boolean {
  return record.account?.termsVersion === CURRENT_TERMS && !record.account.disabledAt && !record.trial && !record.subscription && !record.tester && !record.business && !caller.owner;
}

/**
 * Starts the account's trial of TRIAL_PLAN, its TRIAL_SIGNUPS sign-ups none used, on this
 * computer: the record with it, or why there is none (the computer had one, or the app sent no
 * machine key).
 */
async function startTrial(
  table: Accounts,
  caller: Caller,
  record: AccountRecord,
  at: Date,
  computerKey: (machineKey: string) => Promise<string>,
  log: Log,
): Promise<{ record: AccountRecord; trialRefused?: TrialRefused }> {
  if (!caller.machineKey) {
    log.info("trial not started", { reason: "computer_unidentified" });
    return { record, trialRefused: "computer_unidentified" };
  }
  const trial = { plan: TRIAL_PLAN, startedAt: timestamp(at), signups: TRIAL_SIGNUPS, installationId: caller.installationId, computer: await computerKey(caller.machineKey) };
  // A second try only if another request was starting it at the same moment and none is there yet.
  for (let attempt = 0; attempt < 2; attempt++) {
    const outcome = await table.startTrial(caller.userId, trial);
    if (outcome === "started") {
      log.info("trial started", { plan: trial.plan, signups: trial.signups });
      const { installationId, ...started } = trial;
      return { record: { ...record, trial: { ...started, signupsUsed: 0, ...(installationId ? { installationId } : {}) } } };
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

/** The route of the account's email changed (accountEmail.ts), which GET /me's function serves too: the stack's resources are few (docs/deployment.md). */
export const EMAIL_ROUTE = "POST /account/email";

const me = meHandler(accountsFromEnvironment);
const email = accountEmailHandler(accountsFromEnvironment);
export const handler = (event: APIGatewayProxyEventV2WithJWTAuthorizer) => (event.requestContext.routeKey === EMAIL_ROUTE ? email(event) : me(event));
