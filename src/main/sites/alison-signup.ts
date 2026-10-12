import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Alison (free online courses), on its own site: "Sign Up" with the first and last name, email and
 * a password; its button agrees to the terms and creates the free account.
 */
export default {
  kind: "signup",
  id: "alison-signup",
  name: "Alison",
  startUrl: "https://alison.com/register",
  allowedDomains: ["alison.com"],
  category: "education",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
