import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Mt. Shasta Ski Park's e-store: "Create an Account" with the email, first and last name, date of
 * birth, phone, a password and an updates box (unticked). "Register" creates the free webstore
 * account.
 */
export default {
  kind: "signup",
  id: "mtshasta-signup",
  name: "Mt. Shasta Ski Park",
  startUrl: "https://estore.skipark.com/register",
  allowedDomains: ["skipark.com"],
  category: "travel",
  platform: "ski-estore",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
