import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Pei Wei's ordering site (on Olo): first and last name, email, phone, password, an optional
 * referral code and a terms box; "Sign Up" makes the account and signs in. A browser signed in
 * to an account is answered "Could not create account: Missing required scope(s).", so there is
 * nothing to create.
 */
export default {
  kind: "signup",
  id: "peiwei-signup",
  name: "Pei Wei",
  startUrl: "https://order.peiwei.com/sign-up?referrer=%2F",
  allowedDomains: ["peiwei.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input#password', 30_000);
    // Its terms box doesn't take the filler's click (it stayed unticked and "Sign Up" was answered
    // "Required" on two runs): ticked by its own element first.
    await ctx.cdp.evaluate(`void (b => b && !b.checked && b.click())(document.querySelector('input[name="terms_and_conditions"]'))`);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form:has(input#password)', existingAccount: /\bmissing required scope\(s\)/i, maxSteps: 2 });
  },
} satisfies SignupAdapter;
