import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { trialSignups } from "../lib/accountState.ts";
import { json, jsonBody, type Response, route, timestamp } from "../lib/http.ts";
import { log as defaultLog, type Log } from "../lib/log.ts";
import { fingerprintSecret } from "../lib/computers.ts";
import { claimOf, FINGERPRINT, notClaimed, personOf, profileKeyOf, running } from "../lib/profiles.ts";
import { CODE } from "../lib/runs.ts";

export interface TrialSignupsOptions {
  now?: () => Date;
  /** The fingerprint secret (computers.ts), which the sign-up's person is keyed with. */
  secret?: () => Promise<string>;
  log?: Log;
}

/**
 * POST /trial/signups {profile, site, fingerprint} (docs/api-contract.md), behind the account
 * checks, from the device that holds the session: a sign-up (or simple sign-up) site is starting,
 * on the free trial (plans.ts), and takes one of the trial's sign-ups before it does, for the
 * person whose fingerprint the app sends, which must be the account's claimed person (409
 * profile_not_claimed otherwise, on any plan), its claim a draft no more (profiles.ts, running). One a site, profile and person: the same again (a
 * retry, or the app asking twice) takes none, but the profile edited into another person takes a
 * sign-up of its own at each site, so editing never runs a site again free. The trial is for any
 * number of profiles (a `profile` a TRIAL item kept from when it was for one is never read); with its
 * sign-ups all taken, a new site is refused (403 trial_signups_used), and once
 * TRIAL_FINISH_MINUTES are over the account is expired (`trial_ended`). An account that isn't on
 * the trial (a plan, a tester's, the owner's) takes nothing: `taken: false, reason: "not_trial"`.
 *
 * The codes are the app's (runs.ts): the backend can tell profiles and sites apart, but never
 * which they are.
 */
export function trialSignupsHandler(accounts: () => Accounts, options: TrialSignupsOptions = {}) {
  const now = options.now ?? (() => new Date());
  const log = options.log ?? defaultLog;
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedAccount(
      accounts,
      async ({ event, caller, record, status }) => {
        const body = jsonBody(event);
        const profile = body?.profile;
        const site = body?.site;
        const fingerprint = body?.fingerprint;
        if (typeof profile !== "string" || !CODE.test(profile) || typeof site !== "string" || !CODE.test(site) || typeof fingerprint !== "string" || !FINGERPRINT.test(fingerprint)) {
          return json(400, { error: "bad_request", message: 'The body is {"profile": "<the profile\'s code>", "site": "<the site\'s code>", "fingerprint": "<the person\'s, as claimed>"}: codes of 22 base64url characters, and a fingerprint of 43' });
        }
        const claim = claimOf(record, profileKeyOf(fingerprint, await (options.secret ?? fingerprintSecret)()));
        if (!claim) {
          log.info("trial sign-up refused", { reason: "profile_not_claimed" });
          return notClaimed();
        }
        await running(accounts(), caller.userId, claim);
        const person = personOf(claim);
        if (status.state !== "TRIAL" || !record.trial) return json(200, { signup: { taken: false, reason: "not_trial" }, trial: null });
        const table = accounts();
        const userId = caller.userId;
        let trial = record.trial;
        // Once, and again only where another sign-up was taken at the same moment.
        for (let round = 0; round < 4; round++) {
          const counts = trialSignups(trial);
          if (!counts.signupsLeft) {
            if (await table.trialSignupTaken(userId, site, person)) return answer(false, "taken_before", counts);
            return json(403, { error: "trial_signups_used", trial: counts });
          }
          const at = timestamp(now());
          const outcome = await table.takeTrialSignup(userId, { profile, site, person, at, seen: counts.signupsUsed, last: counts.signupsLeft === 1 });
          if (outcome === "exists") return answer(false, "taken_before", counts);
          if (outcome === "taken") {
            const after = trialSignups({ ...trial, signupsUsed: counts.signupsUsed + 1 });
            log.info("trial sign-up taken", { signupsUsed: after.signupsUsed, signups: after.signups });
            return answer(true, "new_site", after);
          }
          trial = (await table.record(userId)).trial ?? trial;
        }
        throw new Error("The trial kept changing under the request");
      },
      { now },
    ),
    log,
  );
}

/** The answer: whether a sign-up was taken now, and why (a new site; or one taken before, which uses none), and the trial's counts. */
function answer(taken: boolean, reason: "new_site" | "taken_before", trial: ReturnType<typeof trialSignups>): Response {
  return json(200, { signup: { taken, reason }, trial });
}

export const handler = trialSignupsHandler(accountsFromEnvironment);
