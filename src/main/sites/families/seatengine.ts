import { withPasswordRule } from "../../adapters/kit/password";
import { text, type SiteQuestion } from "../../adapters/questions";
import { fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/** Seat Engine's rule, in its own words: at least 12 characters with an upper- and a lower-case letter, a number and a special character. */
const PASSWORD_RULE = /^(?=.*[A-Z])(?=.*[a-z])(?=.*\d)(?=.*[^A-Za-z0-9]).{12,}$/;

/**
 * Its two password boxes share one id, so the confirmation's label names neither; the box is
 * known by its name, user[password_confirmation].
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "accountPassword", ask: [/password_confirmation/], controls: ["text"], answer: (p, f) => (p.accountPassword && f.inputType === "password" ? text(p.accountPassword) : null) },
];

/**
 * A comedy club's ticket account on Seat Engine, on the club's own domain: /signup asks first and last name, the email and the password twice; "Sign Up" creates the
 * account. The footer's newsletter box ("Sign me up!") is another form, never filled. Its styles
 * and scripts come from seatengine.com. The account is Seat Engine's, not the club's: once one club
 * had made it, every other club's Sign Up came back to its form (/users), both profiles, so only
 * one club is kept.
 */
export function seatEngineSignup(id: string, name: string, origin: string, domain: string): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `${origin}/signup`,
    allowedDomains: [domain, "seatengine.com"],
    category: "entertainment",
    async fill(ctx) {
      const run = withPasswordRule(ctx, PASSWORD_RULE, `${name} takes only passwords of 12 or more characters with an upper- and a lower-case letter, a number and a special character`);
      const form = "form#new_user";
      await run.cdp.waitFor(`${form} input[type="password"]`, 30_000);
      // One page, so there is never a button to advance with.
      return fillSteps(run, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2, questions: QUESTIONS });
    },
  };
}
