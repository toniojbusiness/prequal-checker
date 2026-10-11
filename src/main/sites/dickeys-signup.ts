import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Dickey's Barbecue Pit, on its own site. Its sign-up page is one form: first and last name, a
 * phone, an optional address and date of birth, email and password, a referral-code box (left)
 * and a marketing-texts consent box (unticked). "Sign Up" creates the rewards account; the site
 * stays on the page as it does, and answers "Email is taken!" for an email it knows.
 */
export default {
  kind: "signup",
  id: "dickeys-signup",
  name: "Dickey's Barbecue Pit",
  startUrl: "https://www.dickeys.com/signup",
  allowedDomains: ["dickeys.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="firstName"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form:has(input[name="firstName"])', existingAccount: /\bemail is taken\b/i, maxSteps: 2 });
  },
} satisfies SignupAdapter;
