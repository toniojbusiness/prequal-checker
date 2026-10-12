import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * edX (online courses), on its own sign-in (authn.edx.org): "Start learning with edX" with the full
 * name, email, a public username, a password, country and a marketing box (unticked). "Create an
 * account for free" creates the free course-audit account.
 */
export default {
  kind: "signup",
  id: "edx-signup",
  name: "edX",
  startUrl: "https://authn.edx.org/register",
  allowedDomains: ["edx.org"],
  category: "education",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
