import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Taskrabbit (home help), on its own sign-in (login.taskrabbit.com): "Create your account" with the
 * email, first and last name, phone, ZIP, a password and the terms box (ticked). "Sign Up" creates
 * the free client account.
 */
export default {
  kind: "signup",
  id: "taskrabbit-signup",
  name: "Taskrabbit",
  startUrl: "https://www.taskrabbit.com/signup",
  allowedDomains: ["taskrabbit.com"],
  category: "services",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
