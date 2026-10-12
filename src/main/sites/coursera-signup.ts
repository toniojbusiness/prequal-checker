import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Coursera, on its own site: the "Log in or create account" dialog takes the email first
 * (Continue), then the name and password step. A free learner account (course audits).
 */
export default {
  kind: "signup",
  id: "coursera-signup",
  name: "Coursera",
  startUrl: "https://www.coursera.org/?authMode=signup",
  allowedDomains: ["coursera.org"],
  category: "education",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /^continue$/i, submit: /^(join for free|create account|sign up|continue)$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
