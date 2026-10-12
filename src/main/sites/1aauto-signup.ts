import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * 1A Auto (car parts), on its own site: its login page has the sign-in form beside the register
 * form (email and password each), under an invisible reCAPTCHA Enterprise badge (no box).
 * "Register" creates the account; the sign-in form is never filled.
 */
export default {
  kind: "signup",
  id: "1aauto-signup",
  name: "1A Auto",
  startUrl: "https://www.1aauto.com/login",
  allowedDomains: ["1aauto.com"],
  category: "retail-tools",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
