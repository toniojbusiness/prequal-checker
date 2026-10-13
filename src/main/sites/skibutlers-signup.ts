import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Ski Butlers' free account (ski and snowboard rental delivery): first and last name, phone, email
 * and password twice. "Sign Up" makes it.
 */
export default {
  kind: "signup",
  id: "skibutlers-signup",
  name: "Ski Butlers",
  startUrl: "https://my.skibutlers.com/register",
  allowedDomains: ["skibutlers.com"],
  category: "travel",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form:has(input[type="password"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
