import { check, type SiteQuestion } from "../../adapters/questions";
import { withPasswordRule } from "../../adapters/kit/password";
import type { PasswordRule } from "../../adapters/passwords";
import { waitForBox } from "../../adapters/kit/signupSteps";
import { fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/**
 * A venue's "No, please do not send me ..." and "Don't email me offers ..." boxes say no to its
 * marketing by being ticked, so they are ticked.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "noMarketing", ask: [/^no,? please do not (send|contact|email|mail)\b/, /^don'?t (call|email|mail|share)\b/], controls: ["checkbox"], answer: () => check() },
];

/**
 * A venue's AudienceView Unlimited box office, on its own ticket host with its own customer list
 * (so one account per venue): /online/createAccount.asp asks the name, the venue's phones, the
 * email, a street address, city, state, country and ZIP, and the password twice (9 or more
 * characters), with contact preference boxes. Its `doWork::WScustomer::insert` button ("Continue",
 * or "Proceed to Checkout" or "Continue to Checkout" at some venues) saves the account, with an
 * empty cart, so nothing is bought. A venue whose rules turn a password down with no reason given
 * declares them (`password`).
 */
export function audienceviewSignup(
  id: string,
  name: string,
  host: string,
  domain: string,
  submit = /^continue$/i,
  password?: { rule: PasswordRule; takes: string },
): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://${host}/online/createAccount.asp`,
    allowedDomains: [domain],
    category: "entertainment",
    async fill(ctx) {
      const run = password ? withPasswordRule(ctx, password.rule, password.takes) : ctx;
      await waitForBox(run, /e-?mail/i);
      // One page, so there is never a button to advance with.
      return fillSteps(run, { next: /(?!)/, submit, signUp: true, maxSteps: 2, questions: QUESTIONS });
    },
  };
}
