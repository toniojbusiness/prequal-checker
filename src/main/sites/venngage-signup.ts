import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Venngage (infographics), on its own site: the free plan from the first and last name, work email
 * and a password, under an invisible reCAPTCHA badge (no box). "Sign up" creates it.
 */
export default {
  kind: "signup",
  id: "venngage-signup",
  name: "Venngage",
  startUrl: "https://infograph.venngage.com/signup",
  allowedDomains: ["venngage.com"],
  category: "services",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
