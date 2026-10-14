import { withPasswordRule } from "../../adapters/kit/password";
import { check, leave, type SiteQuestion } from "../../adapters/questions";
import { fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/** The form's password boxes take 10 to 100 characters (their minlength and maxlength). */
const PASSWORD_RULE = /^.{10,100}$/;

/**
 * The form asks at least one favourite genre (its boxes are all marked required by class), so
 * Comedy is ticked; the optional "How did you hear about us?" box is left empty.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "genre", ask: [/^comedy$/], controls: ["checkbox"], answer: () => check() },
  { id: "referral", ask: [/how did you hear about us/], controls: ["text"], answer: () => leave() },
];

/** What the page says once the account is made; it can keep the create form on the page beside it. */
const MADE = /\baccount created\. you are now signed in\b/i;

/**
 * An independent cinema's account and free rewards program on Cinema Hosting's "cashless"
 * account, on the cinema's own site: /myaccount's "CREATE ACCOUNT" form asks first and last name,
 * the email twice, a cell phone (no code is texted), the password twice and the birth month and
 * year, with the free rewards box the site ticks (a loyalty program, left ticked) and the genre
 * boxes; "CREATE ACCOUNT" creates the account. The sign-in forms beside it are never filled.
 */
export function cinemaHostingSignup(id: string, name: string, domain: string): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://www.${domain}/myaccount`,
    allowedDomains: [domain],
    category: "entertainment",
    async fill(ctx) {
      const form = 'form[action*="cashless_createaccount"]';
      await ctx.cdp.waitFor(`${form} #pw2`, 30_000);
      const run = withPasswordRule(ctx, PASSWORD_RULE, `${name} takes only passwords of 10 to 100 characters`);
      // One page, so there is never a button to advance with.
      return fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2, questions: QUESTIONS, madeText: MADE });
    },
  };
}
