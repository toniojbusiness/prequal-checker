import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Pearson's Jewelry (a jewelry store, Manchester, New Hampshire), on its own site: its log-in page
 * holds the sign-in form and, beside it, a create form asking the name, the email and a password
 * of 8 or more characters; "Create Account" creates the account.
 */
export default {
  kind: "signup",
  id: "pearsons-jewelry-signup",
  name: "Pearson's Jewelry",
  startUrl: "https://www.pearsonsjewelry.com/login",
  allowedDomains: ["pearsonsjewelry.com"],
  category: "retail-jewelry",
  async fill(ctx) {
    const form = "form#register-form";
    await ctx.cdp.waitFor(`${form} input#register-password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
