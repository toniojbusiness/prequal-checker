import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Urban Plates' free rewards account: first and last name, phone, ZIP, email twice and password (8
 * or more, a digit and a letter or symbol), its terms box ticked and its email and text boxes left
 * unticked. "Sign Up" makes it.
 */
export default {
  kind: "signup",
  id: "urbanplates-signup",
  name: "Urban Plates",
  startUrl: "https://urbanplates.com/auth/sign-up",
  allowedDomains: ["urbanplates.com"],
  category: "dining",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
