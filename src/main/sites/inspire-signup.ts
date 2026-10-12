import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Inspire (patient and caregiver communities), on its own site: "Sign Up" takes the email first
 * ("Continue with email"), then a code it emails, which Gmail types, then the account step. A free
 * account.
 */
export default {
  kind: "signup",
  id: "inspire-signup",
  name: "Inspire",
  startUrl: "https://www.inspire.com/join/",
  allowedDomains: ["inspire.com"],
  category: "health",
  emailed: { from: ["inspire.com"] },
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /^continue with email$/i, submit: /^(sign up|create account|join|continue|join inspire)$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
