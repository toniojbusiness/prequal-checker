import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * StretchLab, on Xponential Fitness's member portal (as Club Pilates): one form with the first and
 * last name, email, phone, the password twice, date of birth, an optional referral code and the
 * home studio (a Las Vegas one preselected). "Sign Up" creates the free member account. An email
 * it has an account for is answered "Email is already associated with this studio".
 */
export default {
  kind: "signup",
  id: "stretchlab-signup",
  name: "StretchLab",
  startUrl: "https://members.stretchlab.com/auth/register",
  allowedDomains: ["stretchlab.com", "xpoprod.com"],
  category: "fitness",
  platform: "xponential",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, existingAccount: /\balready associated with this studio\b/i, maxSteps: 2 });
  },
} satisfies SignupAdapter;
