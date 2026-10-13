import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** "Password must be at least 8 characters long and contain at least one non-alphanumeric character." */
const PASSWORD_RULE = /^(?=.*[^A-Za-z0-9]).{8,}$/;

/**
 * Musician Supply (music store), on its own site: email and the password twice; "Create Account"
 * makes the account. The page's reCAPTCHA is invisible.
 */
export default {
  kind: "signup",
  id: "musiciansupply-signup",
  name: "Musician Supply",
  startUrl: "https://www.musiciansupply.com/c/account/create.php",
  allowedDomains: ["musiciansupply.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = "form#create-account-form";
    await ctx.cdp.waitFor(`${form} input#password2`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Musician Supply takes only passwords of 8 or more characters with a symbol");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
