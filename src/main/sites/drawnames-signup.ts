import { clickButtonIfShown } from "../adapters/kit/popups";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Drawnames' free account (Secret Santa draws and wish lists), signed in without a password: the
 * email and "Continue", then the code it emails, which Gmail reads and types. Its cookie notice is
 * answered "I agree" where it covers the form.
 */
export default {
  kind: "signup",
  id: "drawnames-signup",
  name: "Drawnames",
  startUrl: "https://www.drawnames.com/account/sign-in",
  allowedDomains: ["drawnames.com"],
  category: "services",
  emailed: { from: ["drawnames.com"] },
  async fill(ctx) {
    await clickButtonIfShown(ctx.cdp, /^i agree$/i, 6_000);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /^continue$/i, submit: /^(continue|verify|sign in|log in|confirm)$/i, signUp: true, maxSteps: 3 });
  },
} satisfies SignupAdapter;
