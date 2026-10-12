import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Chumash Casino Resort (21 or older), on its own ticket site: "Sign up for an account" with the
 * first and last name, email, phone, an optional Player ID (left empty), date of birth and the
 * password twice, under an invisible reCAPTCHA badge (no box). "SUBMIT" creates the free ticketing
 * account.
 */
export default {
  kind: "signup",
  id: "chumashcasino-signup",
  name: "Chumash Casino Resort",
  startUrl: "https://tickets.chumashcasino.com/account-signup",
  allowedDomains: ["chumashcasino.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
