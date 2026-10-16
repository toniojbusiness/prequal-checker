import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Black Trans Advocacy Coalition (a national advocacy nonprofit), on WordPress: its register page
 * asks the first and last name, a username (the profile's), the email and the password twice;
 * "Create Account" makes the free member-area account, and the page then says "Account registered
 * successfully. Please login here".
 */
export default {
  kind: "signup",
  id: "blacktrans-signup",
  name: "Black Trans Advocacy Coalition",
  startUrl: "https://blacktrans.org/register/",
  allowedDomains: ["blacktrans.org"],
  category: "services",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="confirm_password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2, madeText: /\baccount registered successfully\b/i });
  },
} satisfies SignupAdapter;
