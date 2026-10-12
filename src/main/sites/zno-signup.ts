import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Zno (photo books), on its own site: a free account from the name, email and a password (currency
 * United States). "Sign Up" creates it; prints are bought separately.
 */
export default {
  kind: "signup",
  id: "zno-signup",
  name: "Zno",
  startUrl: "https://www.zno.com/sign-up",
  allowedDomains: ["zno.com"],
  category: "retail-print",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
