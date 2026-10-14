import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** SportsCardsPro's free account (a sports card price guide; paid tiers are optional): email and password. "Create Account" makes it. */
export default {
  kind: "signup",
  id: "sportscardspro-signup",
  name: "SportsCardsPro",
  startUrl: "https://www.sportscardspro.com/create-account",
  allowedDomains: ["sportscardspro.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form:has(input[type="password"])', existingAccount: /\ba user with that email address already exists\b/i, maxSteps: 2 });
  },
} satisfies SignupAdapter;
