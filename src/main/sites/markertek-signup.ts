import { withPasswordRule } from "../adapters/kit/password";
import { choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The form's password rule, in its own words: "8-64 characters and contains at least one number". */
const PASSWORD_RULE = /^(?=.*\d).{8,64}$/;

/** "Business Type" lists trades for its pro customers; a person's own account is "Individual / Other". */
const QUESTIONS: SiteQuestion[] = [{ id: "businessType", ask: [/\bbestdescribe\b/], controls: ["select"], answer: () => choice(/^individual \/ other$/i) }];

/**
 * Markertek, on its own storefront. Its create-account page is one form: first and last name,
 * optional company and title, email twice, the password twice, a business type (see QUESTIONS),
 * mailing and catalog boxes (unticked if the site ticks them), country and an optional address
 * and mobile number. "Create My Account" checks the form, runs the page's invisible reCAPTCHA
 * and creates the account, agreeing to the terms by the click itself ("By creating an account,
 * you agree to Markertek's Terms & Conditions").
 */
export default {
  kind: "signup",
  id: "markertek-signup",
  name: "Markertek",
  startUrl: "https://www.markertek.com/cart/create-account",
  allowedDomains: ["markertek.com"],
  async fill(ctx) {
    const form = "form#form1";
    await ctx.cdp.waitFor(`${form} #first_name`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Markertek takes only passwords of 8 to 64 characters with at least one number");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create my account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
