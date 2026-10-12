import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Unity by Hard Rock's own site (its loyalty program for casinos, hotels and cafes): names,
 * address, birth date, phone, email, password twice, a terms box and a marketing box, unticked;
 * "Join Unity" makes the free membership.
 */
export default {
  kind: "signup",
  id: "hardrock-unity-signup",
  name: "Unity by Hard Rock",
  startUrl: "https://unity.hardrock.com/sign-up",
  allowedDomains: ["hardrock.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form#CreateAccountForm input#confirmation', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^join unity$/i, signUp: true, form: 'form#CreateAccountForm', maxSteps: 2 });
  },
} satisfies SignupAdapter;
