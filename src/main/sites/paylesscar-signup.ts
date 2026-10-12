import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Payless Perks' own enrollment (Avis Budget Group, apart from Avis and Budget): names, city,
 * country, state, birth date, email, username and a password of 10 or more characters; its create
 * button makes the free profile. The sign-in form beside it is never filled.
 */
export default {
  kind: "signup",
  id: "paylesscar-signup",
  name: "Payless Perks",
  startUrl: "https://www.paylesscar.com/en/profile/sign-up",
  allowedDomains: ["paylesscar.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form#enrollmentForm input[name="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^(save|join|enroll|sign up|create account)$/i, signUp: true, form: 'form#enrollmentForm', maxSteps: 2 });
  },
} satisfies SignupAdapter;
