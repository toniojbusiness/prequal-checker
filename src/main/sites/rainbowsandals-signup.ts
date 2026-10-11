import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The form's password rule, in its own words: "Minimum 8 characters", "Must use numbers, upper case
 * letters, lower case letters, and symbols", "Not repeated sequences/characters" (no character
 * twice in a row, as far as it can be told).
 */
const PASSWORD_RULE = /^(?=.*\d)(?=.*[a-z])(?=.*[A-Z])(?=.*[^A-Za-z0-9])(?!.*(.)\1).{8,}$/;

/**
 * Rainbow Sandals, on its own storefront. Its register page is one form: first and last name,
 * email twice, the password twice and "Email me news and special offers", which the site ticks
 * (unticked). "Create account" creates the account.
 */
export default {
  kind: "signup",
  id: "rainbowsandals-signup",
  name: "Rainbow Sandals",
  startUrl: "https://www.rainbowsandals.com/account/register",
  allowedDomains: ["rainbowsandals.com"],
  async fill(ctx) {
    const form = "form#customer_register";
    await ctx.cdp.waitFor(form, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Rainbow Sandals takes only passwords of at least 8 characters with a number, an upper and a lower case letter and a symbol, and no character twice in a row");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
