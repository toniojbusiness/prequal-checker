import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * ORIGIN PC, on its own storefront. Its register page is one form: email twice and the password
 * twice. "Create Account" creates the account.
 */
export default {
  kind: "signup",
  id: "originpc-signup",
  name: "ORIGIN PC",
  startUrl: "https://www.originpc.com/account/register/",
  allowedDomains: ["originpc.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor("form#registerForm", 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: "form#registerForm", maxSteps: 2 });
  },
} satisfies SignupAdapter;
