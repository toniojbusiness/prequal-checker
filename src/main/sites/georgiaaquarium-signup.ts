import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Georgia Aquarium, on its own site: "Register for a New Account" with the email, the password
 * twice, first and last name, address, city, state, ZIP, country, phone and two text-message boxes
 * (unticked). "Create Account" creates the free ticketing account.
 */
export default {
  kind: "signup",
  id: "georgiaaquarium-signup",
  name: "Georgia Aquarium",
  startUrl: "https://www.georgiaaquarium.org/register/",
  allowedDomains: ["georgiaaquarium.org"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
