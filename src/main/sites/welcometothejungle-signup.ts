import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Welcome to the Jungle (Otta, job search), on its own site: a free job-seeker account from the
 * first name, email, a password and a news box (unticked), under an invisible reCAPTCHA badge (no
 * box). "Agree and create profile" agrees to the terms and creates it.
 */
export default {
  kind: "signup",
  id: "welcometothejungle-signup",
  name: "Welcome to the Jungle (Otta)",
  startUrl: "https://www.welcometothejungle.com/en/authenticate/signup",
  allowedDomains: ["welcometothejungle.com"],
  category: "services",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^agree and create profile$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
