import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Carrd (one-page sites), on its own site: the free plan from one form with the name, email, the
 * password twice, a news box (unticked) and a terms box (ticked), under an invisible reCAPTCHA.
 * "Sign Up" creates it.
 */
export default {
  kind: "signup",
  id: "carrd-signup",
  name: "Carrd",
  startUrl: "https://carrd.com/signup",
  allowedDomains: ["carrd.co", "carrd.com"],
  category: "services",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
