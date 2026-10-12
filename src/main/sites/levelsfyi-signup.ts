import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Levels.fyi (salary data), on its own site: "Create your account" with the email and a password;
 * "Continue" creates the free account and agrees to its terms.
 */
export default {
  kind: "signup",
  id: "levelsfyi-signup",
  name: "Levels.fyi",
  startUrl: "https://www.levels.fyi/signup",
  allowedDomains: ["levels.fyi"],
  category: "services",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
