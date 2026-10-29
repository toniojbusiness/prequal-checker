import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Club Pilates, on Xponential Fitness's member portal: "Create an Account" is one form with the
 * first and last name, email, phone, the password twice, date of birth, an optional referral code
 * and the home studio (a Las Vegas one preselected). "Sign Up" creates the free member account;
 * classes are paid for separately.
 */
export default {
  kind: "signup",
  id: "clubpilates-signup",
  name: "Club Pilates",
  startUrl: "https://members.clubpilates.com/auth/register",
  allowedDomains: ["clubpilates.com", "xpoprod.com"],
  category: "fitness",
  platform: "xponential",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
