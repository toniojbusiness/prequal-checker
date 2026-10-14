import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * JBL Synthesis (Harman's high-end home theater brand, its US store), on Salesforce Commerce Cloud like Lexicon: its register page asks first and last name,
 * the email twice and a password twice; "Create Account" makes the account. The page asks for a
 * password that starts with a capital letter and has at least 8 characters, a number and a special
 * character.
 */
export default {
  kind: "signup",
  id: "jblsynthesis-signup",
  name: "JBL Synthesis",
  startUrl: "https://www.jblsynthesis.com/register",
  allowedDomains: ["jblsynthesis.com"],
  platform: "sfcc",
  category: "retail-electronics",
  async fill(ctx) {
    const form = "form#RegistrationForm";
    await ctx.cdp.waitFor(`${form} input#dwfrm_profile_login_passwordconfirm`, 30_000);
    const run = withPasswordRule(ctx, /^(?=[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,255}$/, "JBL Synthesis takes only passwords of 8 or more characters that start with a capital letter and have a number and a special character");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
