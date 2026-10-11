import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Buck Knives' BigCommerce store (headless): name, address, email, phone and password twice;
 * "Create Account" makes it.
 */
export default {
  kind: "signup",
  id: "buckknives-signup",
  name: "Buck Knives",
  startUrl: "https://www.buckknives.com/account/create/",
  allowedDomains: ["buckknives.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form[name="account-create"] input#password-confirmation-account-create', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form[name="account-create"]', maxSteps: 2 });
  },
} satisfies SignupAdapter;
