import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { accountStatus, neverBilled } from "../lib/accountState.ts";
import { signedIn, signedOutRefusal } from "../lib/caller.ts";
import { computerKeyFromEnvironment } from "../lib/computers.ts";
import { removed, standingOf } from "../lib/devices.ts";
import { json, jsonBody, route, timestamp } from "../lib/http.ts";
import { log as defaultLog, type Log } from "../lib/log.ts";
import { computersOf, overlaps, referralCodeOf } from "../lib/referrals.ts";
import { type Rewards, rewardsFromEnvironment } from "../lib/rewards.ts";
import { CURRENT_TERMS } from "../lib/terms.ts";

export interface ReferralClaimOptions {
  now?: () => Date;
  /** The TRIALCOMPUTER# key of an app's machine key (computers.ts). */
  computerKey?: (machineKey: string) => Promise<string>;
  rewards?: Rewards;
  log?: Log;
}

/**
 * POST /referrals/claim {code} (docs/api-contract.md): the account enters a friend's referral code
 * (referrals.ts), which the app sends once the terms are accepted after a sign-up that typed one,
 * or from the Account card. Once an account, and only before it chooses a plan (no subscription,
 * nor a card saved for Run: 409 referral_too_late); never for the owner's or a running tester's
 * (403 billing_exempt). The friend is credited once this account makes its first payment.
 *
 * Like the billing routes, it needs no registered device or session, as it comes right after a
 * sign-up, but the computer's machine key (400 computer_unidentified without it): a code of a
 * friend's account that was used on this computer is refused (409 referral_same_computer), as is
 * the account's own (409 referral_own_code), that of an account that entered this one's (409
 * referral_mutual: one referral between two accounts), and one that is no account's (404
 * referral_code_unknown). The terms first (403 terms_required), and not turned off (403
 * account_disabled).
 */
export function claimHandler(accounts: () => Accounts, options: ReferralClaimOptions = {}) {
  const now = options.now ?? (() => new Date());
  const log = options.log ?? defaultLog;
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    signedIn(async ({ event, caller }) => {
      const table = accounts();
      const record = await table.record(caller.userId);
      const at = now();
      const signedOut = signedOutRefusal(record.account, caller);
      if (signedOut) return signedOut;
      if (standingOf(record, caller) === "REMOVED") return removed();
      if (record.account?.termsVersion !== CURRENT_TERMS) return json(403, { error: "terms_required", current: CURRENT_TERMS });
      if (record.account.disabledAt) return json(403, { error: "account_disabled" });
      if (neverBilled(accountStatus({ ...record, owner: caller.owner }, at))) return json(403, { error: "billing_exempt", message: "This account is never billed" });
      const code = referralCodeOf(jsonBody(event)?.code);
      if (!code) return json(400, { error: "bad_request", message: 'The body is {"code": "<the friend\'s referral code: 8 letters and digits>"}' });
      if (!caller.machineKey) return json(400, { error: "computer_unidentified", message: "X-Machine-Key is the computer's machine key" });
      const refuse = (status: number, error: string, message: string) => {
        log.info("referral refused", { reason: error });
        return json(status, { error, message });
      };
      if (record.referred) return refuse(409, "referral_exists", "This account entered a referral code already");
      if (record.subscription) return refuse(409, "referral_too_late", "A referral code is entered before the account chooses a plan");
      const rewards = options.rewards ?? rewardsFromEnvironment();
      const referrerId = await rewards.referrerOf(code);
      if (!referrerId) return refuse(404, "referral_code_unknown", "That referral code is no account's");
      if (referrerId === caller.userId) return refuse(409, "referral_own_code", "That's this account's own referral code");
      const computer = await (options.computerKey ?? computerKeyFromEnvironment)(caller.machineKey);
      const referrer = await table.record(referrerId);
      const mine = computersOf(record).add(computer);
      if (overlaps(mine, computersOf(referrer))) return refuse(409, "referral_same_computer", "That referral code's account was used on this computer");
      // Two accounts referring each other: one referral between them, the first.
      if (referrer.referred?.referrerId === caller.userId) return refuse(409, "referral_mutual", "That referral code's account entered this account's code");
      const referred = { referrerId, code, referredAt: timestamp(at), state: "PENDING" as const };
      if ((await rewards.claimReferral(caller.userId, referred)) === "conflict") return refuse(409, "referral_exists", "This account entered a referral code already");
      log.info("referral entered");
      return json(200, { referral: { code, state: referred.state } });
    }),
    log,
  );
}

export const handler = claimHandler(accountsFromEnvironment);
