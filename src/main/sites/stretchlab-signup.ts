import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * StretchLab, on Xponential Fitness's member portal (as Club Pilates): one form with the first and
 * last name, email, phone, the password twice, date of birth, an optional referral code and the
 * home studio (a Las Vegas one preselected). "Sign Up" creates the free member account.
 */
export default {
  kind: "signup",
  id: "stretchlab-signup",
  name: "StretchLab",
  startUrl: "https://members.stretchlab.com/auth/register",
  allowedDomains: ["stretchlab.com"],
  category: "fitness",
  platform: "xponential",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
