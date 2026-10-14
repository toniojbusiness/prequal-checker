import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Bob's Sports Chalet (ski, snowboard and outdoor shop, Bristol, Connecticut), on its own
 * ColdFusion site: the sign-in page carries a log-in form and a "Register now" form (the email and a
 * password); that form's "Create Account" creates the account. The log-in form is never sent.
 */
export default {
  kind: "signup",
  id: "bobssportschalet-signup",
  name: "Bob's Sports Chalet",
  startUrl: "https://www.bobssportschalet.com/login.cfm",
  allowedDomains: ["bobssportschalet.com"],
  category: "retail-sports",
  async fill(ctx) {
    const form = 'form[action*="CREATEACCOUNT" i]';
    await ctx.cdp.waitFor(`${form} input[name="passwrdReg" i]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
