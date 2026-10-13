import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Ancient Nutrition (supplements), on its own site: its account page's create form asks the name, email and a password; "Create Account" creates the account. */
export default {
  kind: "signup",
  id: "ancientnutrition-signup",
  name: "Ancient Nutrition",
  startUrl: "https://ancientnutrition.com/account",
  allowedDomains: ["ancientnutrition.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = 'form:has(input[type="password"]):has(input[name*="first" i], input[id*="first" i])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
