import { withPasswordRule } from "../adapters/kit/password";
import { check, leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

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

/**
 * Quaker Cinema (New Philadelphia, Ohio) and its free Quaker Rewards, on Cinema Hosting's
 * "cashless" account: /myaccount's "CREATE ACCOUNT" form asks first and last name, the email
 * twice, a cell phone (no code is texted), the password twice and the birth month and year, with
 * the free rewards box the site ticks (a loyalty program, left ticked) and the genre boxes; "CREATE
 * ACCOUNT" creates the account. The sign-in forms beside it are never filled.
 */
export default {
  kind: "signup",
  id: "quakercinema-signup",
  name: "Quaker Cinema",
  startUrl: "https://www.quakercinema.com/myaccount",
  allowedDomains: ["quakercinema.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = 'form[action*="cashless_createaccount"]';
    await ctx.cdp.waitFor(`${form} #pw2`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Quaker Cinema takes only passwords of 10 to 100 characters");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2, questions: QUESTIONS });
  },
} satisfies SignupAdapter;
