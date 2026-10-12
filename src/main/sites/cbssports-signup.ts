import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * CBS Sports, on Paramount's account system: one free-account form with first and last name, email,
 * date of birth, ZIP, the password and three email opt-in boxes (unticked), under an invisible
 * reCAPTCHA Enterprise badge (no box). "Agree and Continue" agrees to the terms and creates the
 * account.
 */
export default {
  kind: "signup",
  id: "cbssports-signup",
  name: "CBS Sports",
  startUrl: "https://www.cbssports.com/registration",
  allowedDomains: ["cbssports.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^agree and continue$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
