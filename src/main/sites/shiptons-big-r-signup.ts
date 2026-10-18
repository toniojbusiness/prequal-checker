import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Shipton's Big R (farm and ranch stores, Montana and Wyoming), on its own site: its create page
 * holds a sign-in form and, beside it, the create form: the name, email, a phone (no code is
 * texted) and the password twice; "Create Account" makes the account.
 */
export default {
  kind: "signup",
  id: "shiptons-big-r-signup",
  name: "Shipton's Big R",
  startUrl: "https://shiptonsbigr.com/create-account",
  allowedDomains: ["shiptonsbigr.com"],
  category: "retail-tools",
  async fill(ctx) {
    const form = "form#createAccountForm";
    await ctx.cdp.waitFor(`${form} input#createAccountFormpassword_confirm`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
