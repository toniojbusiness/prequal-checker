import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Girard-Perregaux's own site: title, names, birth date, country, language, interests, email,
 * password twice and consent boxes; "Create an account" makes it.
 */
export default {
  kind: "signup",
  id: "girard-perregaux-signup",
  name: "Girard-Perregaux",
  startUrl: "https://www.girard-perregaux.com/account/create-account",
  allowedDomains: ["girard-perregaux.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="confirmPassword"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form: 'form:has(input[name="confirmPassword"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
