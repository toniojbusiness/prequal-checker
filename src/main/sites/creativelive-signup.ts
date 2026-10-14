import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * CreativeLive (photography, art, music and craft classes), on its own Rails site. Its sign-up
 * page is one form: first and last name, email, password, a required phone number (typed only; no
 * code is sent) and an optional company (left empty); "Create Account" makes the free account.
 * Classes are bought separately.
 */
export default {
  kind: "signup",
  id: "creativelive-signup",
  name: "CreativeLive",
  startUrl: "https://www.creativelive.com/users/sign_up",
  allowedDomains: ["creativelive.com"],
  category: "education",
  async fill(ctx) {
    const form = "form#new_user";
    await ctx.cdp.waitFor(`${form} input#user_day_phone`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
