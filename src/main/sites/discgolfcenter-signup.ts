import { check, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { clickLink } from "../adapters/kit/links";

/** Its over-13 box, which Create asks for ("Please verify that you are over 13 years old."), by its name. */
const QUESTIONS: SiteQuestion[] = [{ id: "ageAffirmation", ask: [/form_createover13/], controls: ["checkbox"], answer: () => check() }];

/**
 * Disc Golf Center's own site: its sign-in page's "Create an account" link shows the create form
 * (email, password twice and an over-13 box); "Create" makes the account.
 */
export default {
  kind: "signup",
  id: "discgolfcenter-signup",
  name: "Disc Golf Center",
  startUrl: "https://www.discgolfcenter.com/user_LogIn.php",
  allowedDomains: ["discgolfcenter.com"],
  async fill(ctx) {
    // The create form shows once its "Create an account" link is followed.
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    await clickLink(ctx.cdp, /^create an account$/i);
    await ctx.cdp.waitFor('input#form_createPassword1', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create$/i, signUp: true, questions: QUESTIONS, form: 'form:has(input#form_createPassword1)', maxSteps: 2 });
  },
} satisfies SignupAdapter;
