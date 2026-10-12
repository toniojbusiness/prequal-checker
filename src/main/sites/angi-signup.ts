import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Angi (home services), on its own sign-in (id.angi.com): "Let's create your account" takes the
 * email first ("Create Account"), then a code it emails, which Gmail types, and the account step. A
 * free homeowner account.
 */
export default {
  kind: "signup",
  id: "angi-signup",
  name: "Angi",
  startUrl: "https://www.angi.com/auth/login?flow=register",
  allowedDomains: ["angi.com"],
  category: "services",
  emailed: { from: ["angi.com"] },
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /^create account$/i, submit: /^(create account|sign up|continue|finish)$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
