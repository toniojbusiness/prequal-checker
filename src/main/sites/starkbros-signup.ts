import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Stark Bro's own site: full name, email, password twice, billing ZIP, a catalog question and a
 * terms box; "Create My Account" makes it.
 */
export default {
  kind: "signup",
  id: "starkbros-signup",
  name: "Stark Bro's",
  startUrl: "https://www.starkbros.com/account/register",
  allowedDomains: ["starkbros.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input#RegistrationPassword', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create my account$/i, signUp: true, form: 'form:has(input#RegistrationPassword)', maxSteps: 2 });
  },
} satisfies SignupAdapter;
