import { declineCookies } from "../adapters/kit/cookieBanner";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * OpenStax (Rice University's free textbooks), on its own site: "Set up your account" with the
 * first and last name, email, an optional school name, a password, a marketing box (unticked) and
 * the terms box (ticked). "Continue" creates it; step 2 is a PIN it emails, which Gmail types.
 */
export default {
  kind: "signup",
  id: "openstax-signup",
  name: "OpenStax",
  startUrl: "https://accounts.openstax.org/i/signup/student",
  allowedDomains: ["openstax.org"],
  category: "education",
  emailed: { from: ["openstax.org", "rice.edu"] },
  async fill(ctx) {
    await declineCookies(ctx.cdp);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
