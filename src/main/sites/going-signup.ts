import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Going (flight deals), on its own sign-in (auth.going.com): "Sign up to create your account with
 * Going" with the email and a password; "Continue" creates the free Limited plan account (Premium
 * and Elite are optional, never started).
 */
export default {
  kind: "signup",
  id: "going-signup",
  name: "Going (flight deals)",
  startUrl: "https://www.going.com/signup",
  allowedDomains: ["going.com"],
  category: "travel",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
