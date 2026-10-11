import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * MotoSport's own site: its register form beside the sign-in form (email and password twice);
 * "Create New Account" makes it.
 */
export default {
  kind: "signup",
  id: "motosport-signup",
  name: "MotoSport",
  startUrl: "https://www.motosport.com/account/login",
  allowedDomains: ["motosport.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form#register-form input#register_password_confirm', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create new account$/i, signUp: true, form: 'form#register-form', maxSteps: 2 });
  },
} satisfies SignupAdapter;
