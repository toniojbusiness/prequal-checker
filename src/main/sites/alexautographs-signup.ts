import { withPasswordRule } from "../adapters/kit/password";
import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** "Password must be 10-128 characters and include a symbol." */
const PASSWORD_RULE = /^(?=.*[^A-Za-z0-9]).{10,128}$/;

/** Its optional mobile phone is left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "mobilePhone", ask: [/^mobile phone\b/], controls: ["text"], answer: () => leave() }];

/**
 * Alexander Historical Auctions (historical autographs and militaria), on its own site. Its log-in
 * page holds the sign-in form and, below it, "Create An Account": first and last name, email, an
 * optional mobile phone and the password twice; "Save & Continue" makes the free account (bidding
 * approval is separate).
 */
export default {
  kind: "signup",
  id: "alexautographs-signup",
  name: "Alexander Historical Auctions",
  startUrl: "https://www.alexautographs.com/login/",
  allowedDomains: ["alexautographs.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = "form#new-account-form";
    await ctx.cdp.waitFor(`${form} input#confirmPassword`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Alexander Historical Auctions takes only passwords of 10 to 128 characters with a symbol");
    return fillSteps(run, { next: /(?!)/, submit: /^save & continue$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 3 });
  },
} satisfies SignupAdapter;
