import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Pedigree Ski Shop (ski and snowboard shop, White Plains, New York), on its own ColdFusion site:
 * the sign-in page carries a log-in form and a "Create an Account" form (the email and a password);
 * that form's "Create Account" creates the account. The log-in form is never sent.
 */
export default {
  kind: "signup",
  id: "pedigreeskishop-signup",
  name: "Pedigree Ski Shop",
  startUrl: "https://www.pedigreeskishop.com/login.cfm?referpage=4&goto=myaccount/home",
  allowedDomains: ["pedigreeskishop.com"],
  category: "retail-sports",
  async fill(ctx) {
    const form = "form#createAccount";
    await ctx.cdp.waitFor(`${form} input[name="PASSWRDREG"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
