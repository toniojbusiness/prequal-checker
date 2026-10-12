import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * PMI (Project Management Institute), on its own sign-in (idp.pmi.org): "Create Your Free PMI
 * Account" with the first and last name, country, email, a password, a news box (unticked) and the
 * terms box (ticked), under an invisible reCAPTCHA Enterprise badge (no box). "Register Now"
 * creates the free non-member account; a verification code it emails follows, which Gmail types.
 */
export default {
  kind: "signup",
  id: "pmi-signup",
  name: "PMI (Project Management Institute)",
  startUrl: "https://idp.pmi.org/register",
  allowedDomains: ["pmi.org"],
  category: "education",
  emailed: { from: ["pmi.org"] },
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register now$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
