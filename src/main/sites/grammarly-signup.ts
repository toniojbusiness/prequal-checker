import { fillSteps } from "../adapters/stepFiller";
import { waitForBox } from "../adapters/kit/signupSteps";
import type { SignupAdapter } from "../adapters/types";

/**
 * Grammarly (writing assistant), on its own site: a free plan account from one form with the email,
 * the password and the name. "Agree and Sign up" agrees to the terms and creates it.
 */
export default {
  kind: "signup",
  id: "grammarly-signup",
  name: "Grammarly",
  startUrl: "https://www.grammarly.com/signup",
  allowedDomains: ["grammarly.com"],
  category: "education",
  // A code may follow by email, which Gmail types.
  emailed: { from: ["grammarly.com"] },
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^agree and sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
