import { withPasswordRule } from "../adapters/kit/password";
import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its password rule (validate.js and the page's limits): 7 to 32 characters with a letter and a digit. */
const PASSWORD_RULE = /^(?=.*\d)(?=.*[A-Za-z]).{7,32}$/;

/** Its "Re-enter Email Address" box is a hidden trap for bots (tabindex -1), never filled. */
const QUESTIONS: SiteQuestion[] = [{ id: "reEmailTrap", ask: [/^re-enter email address$/, /\bp_re_email\b/], controls: ["text"], answer: () => leave() }];

/**
 * eQuilter (quilting fabric), on its own store. Its register page holds the "New Customer" form
 * (first name, email and one password, with a newsletter box the site ticks, unticked) beside
 * the returning-customer log-in forms; "Register my account" makes the account.
 */
export default {
  kind: "signup",
  id: "equilter-signup",
  name: "eQuilter",
  startUrl: "https://www.equilter.com/account/ur_registerform",
  allowedDomains: ["equilter.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = "form#frmRegistration";
    await ctx.cdp.waitFor(`${form} input#p_password`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "eQuilter takes only passwords of 7 to 32 characters with a letter and a digit");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^register my account$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
