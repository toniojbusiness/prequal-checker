import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Sesame (cash-price doctor visits and labs), on its own site: "Join Sesame for free" takes the
 * email, a password and a terms box (ticked) first ("Next"), then the profile step. A free account;
 * visits are paid for per visit.
 */
export default {
  kind: "signup",
  id: "sesame-signup",
  name: "Sesame",
  startUrl: "https://iam.sesamecare.com/signup",
  allowedDomains: ["sesamecare.com"],
  category: "health",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /^next$/i, submit: /^(create account|sign up|finish|done|continue|submit)$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
