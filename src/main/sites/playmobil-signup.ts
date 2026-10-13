import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its password box's pattern: 8 to 20 characters with an upper and a lower case letter, a digit
 * and one of ! @ # $ % ^ * ( ) - \ _ = + { } ; : , .
 */
const PASSWORD_RULE = /^(?=.*[!@#$%^*()\-\\_=+{};:,.])(?=.*\d)(?=.*[a-z])(?=.*[A-Z]).{8,20}$/;

/**
 * PLAYMOBIL USA (toys), on Salesforce Commerce Cloud: a title, first and last name, an optional
 * birthday, the email twice, the password twice, the terms box, ticked, and an email-list box,
 * unticked if the site ticks it; "Create account" makes the account. The page's reCAPTCHA is
 * invisible.
 */
export default {
  kind: "signup",
  id: "playmobil-signup",
  name: "PLAYMOBIL USA",
  startUrl: "https://www.playmobil.com/en-us/register-account/",
  allowedDomains: ["playmobil.com"],
  platform: "sfcc",
  category: "retail-kids",
  async fill(ctx) {
    const form = "form.registrationForm";
    await ctx.cdp.waitFor(`${form} input#dwfrm_profile_login_passwordconfirm`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "PLAYMOBIL takes only passwords of 8 to 20 characters with an upper and a lower case letter, a digit and a symbol");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
