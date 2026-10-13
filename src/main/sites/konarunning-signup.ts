import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Kona Running Company's free account (running store and races, Kona): name, email twice, gender,
 * password twice, address, birth date and phone, its 18-or-older box ticked and its
 * anonymous-donor box left unticked. "Create Account" makes it.
 */
export default {
  kind: "signup",
  id: "konarunning-signup",
  name: "Kona Running Company",
  startUrl: "https://www.konarunningcompany.com/CreateAccount?redirect=%2Fw%2FKonaRun",
  allowedDomains: ["konarunningcompany.com"],
  category: "fitness",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form:has(input[type="password"])', existingAccount: /\bthere is already an account for this email address\b/i, maxSteps: 2 });
  },
} satisfies SignupAdapter;
