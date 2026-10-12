import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Built In (tech jobs), on its own site: "Create Candidate Account" takes the email ("Sign Up",
 * under an invisible reCAPTCHA Enterprise badge, no box) and emails a one-time link, which Gmail
 * opens. A free job-seeker account.
 */
export default {
  kind: "signup",
  id: "builtin-signup",
  name: "Built In",
  startUrl: "https://accounts.builtin.com/Signup",
  allowedDomains: ["builtin.com"],
  category: "services",
  emailed: { from: ["builtin.com"], link: "builtin.com" },
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
