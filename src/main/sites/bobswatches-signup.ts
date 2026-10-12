import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Bob's Watches' own site: its sign-up form beside the sign-in form (email twice and password
 * twice); "Complete Signup" makes the account.
 */
export default {
  kind: "signup",
  id: "bobswatches-signup",
  name: "Bob's Watches",
  startUrl: "https://www.bobswatches.com/verify_login?account_login=1&signup=1",
  allowedDomains: ["bobswatches.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input#login_passwd2', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^complete signup$/i, signUp: true, form: 'form:has(input#login_passwd2)', maxSteps: 2 });
  },
} satisfies SignupAdapter;
