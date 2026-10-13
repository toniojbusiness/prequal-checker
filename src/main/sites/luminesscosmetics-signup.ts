import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** "Your password must contain a minimum of 7 characters." */
const PASSWORD_RULE = /^.{7,}$/;

/**
 * Luminess (airbrush makeup), on Salesforce Commerce Cloud. Its log-in page holds the sign-in form
 * and, beside it, the create form: first and last name, a phone (required; it sends no code), the
 * email twice, the password twice, an email-list box, unticked if the site ticks it, and "By
 * creating an account, I have read, understood and agree to" its terms, ticked; "Create an Account"
 * makes the account.
 */
export default {
  kind: "signup",
  id: "luminesscosmetics-signup",
  name: "Luminess",
  startUrl: "https://www.luminesscosmetics.com/login?rurl=1",
  allowedDomains: ["luminesscosmetics.com"],
  platform: "sfcc",
  category: "retail-beauty",
  async fill(ctx) {
    const form = "form.registration";
    await ctx.cdp.waitFor(`${form} input#registration-form-password-confirm`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Luminess takes only passwords of 7 or more characters");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
