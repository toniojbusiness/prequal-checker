import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Old House Gardens (heirloom bulbs), on its own site. Its log-in page holds the log-in form and,
 * below it, "Create an Account": the email twice and the password twice (8 or more characters);
 * "Create account" makes the account.
 */
export default {
  kind: "signup",
  id: "oldhousegardens-signup",
  name: "Old House Gardens",
  startUrl: "https://oldhousegardens.com/account/login/",
  allowedDomains: ["oldhousegardens.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = "form.register";
    await ctx.cdp.waitFor(`${form} input#register-password-confirm`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
