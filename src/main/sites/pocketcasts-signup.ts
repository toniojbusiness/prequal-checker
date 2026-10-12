import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Pocket Casts (podcasts), on its own site: "Sign up and enjoy your favorite shows" with the email
 * and a password; "Sign up" creates the free account (Plus is optional, never started).
 */
export default {
  kind: "signup",
  id: "pocketcasts-signup",
  name: "Pocket Casts",
  startUrl: "https://play.pocketcasts.com/user/register",
  allowedDomains: ["pocketcasts.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
