import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * 57hours' free account (a guided adventure trips marketplace), signed in without a password: the
 * email and "Continue with Email" (its newsletter box left unticked), then the code it emails,
 * which Gmail reads and types, and "Verify & Continue".
 */
export default {
  kind: "signup",
  id: "fiftysevenhours-signup",
  name: "57hours",
  startUrl: "https://57hours.com/my-account/",
  allowedDomains: ["57hours.com"],
  category: "travel",
  emailed: { from: ["57hours.com"], confirm: /^verify & continue$/i },
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /^continue with email$/i, submit: /^verify & continue$/i, signUp: true, maxSteps: 3 });
  },
} satisfies SignupAdapter;
