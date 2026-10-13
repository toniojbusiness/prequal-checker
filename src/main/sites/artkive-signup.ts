import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Artkive's free account (kids' art books and keepsakes; books and boxes are paid per order): full
 * name, email and password twice. "Sign Up" makes it.
 */
export default {
  kind: "signup",
  id: "artkive-signup",
  name: "Artkive",
  startUrl: "https://account.artkiveapp.com/signup",
  allowedDomains: ["artkiveapp.com"],
  category: "services",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form:has(input[type="password"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
