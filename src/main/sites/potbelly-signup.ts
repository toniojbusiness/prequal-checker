import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Potbelly Perks, Potbelly's free rewards account: first and last name, email, phone, password and
 * an optional birthday, with its email and text-reminder switches left off. "Create Account" makes
 * it.
 */
export default {
  kind: "signup",
  id: "potbelly-signup",
  name: "Potbelly (Potbelly Perks)",
  startUrl: "https://www.potbelly.com/create-account",
  allowedDomains: ["potbelly.com"],
  category: "dining",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: "form:has(input[type=\"password\"])", maxSteps: 2 });
  },
} satisfies SignupAdapter;
