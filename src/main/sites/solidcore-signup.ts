import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * [solidcore] (pilates studios), on its own site: "Log in or Sign up" takes the email first ("Sign
 * Up"), then the account details. A free account; classes are paid for separately.
 */
export default {
  kind: "signup",
  id: "solidcore-signup",
  name: "[solidcore]",
  startUrl: "https://solidcore.co/login",
  allowedDomains: ["solidcore.co"],
  category: "fitness",
  emailed: { from: ["solidcore.co"] },
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /^sign up$/i, submit: /^(create account|sign up|join|create my account)$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
