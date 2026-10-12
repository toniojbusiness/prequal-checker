import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * ReverbNation (music fans and artists), on its own site: "Create Account" with the email and the
 * password twice. "Sign up" creates the free account.
 */
export default {
  kind: "signup",
  id: "reverbnation-signup",
  name: "ReverbNation",
  startUrl: "https://www.reverbnation.com/registration/new",
  allowedDomains: ["reverbnation.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
