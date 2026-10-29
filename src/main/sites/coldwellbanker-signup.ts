import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Coldwell Banker (home search), on its own site: a free account from one form with the name, email
 * and the password twice, under reCAPTCHA v3 (no box). "Create Your Account" creates it.
 */
export default {
  kind: "signup",
  id: "coldwellbanker-signup",
  name: "Coldwell Banker",
  startUrl: "https://www.coldwellbankerhomes.com/sign-up/",
  allowedDomains: ["coldwellbankerhomes.com", "cbhomes.com"],
  category: "services",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create your account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
