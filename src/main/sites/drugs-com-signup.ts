import { clickButtonIfShown } from "../adapters/kit/popups";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Drugs.com, on its own site: a free account (medication lists and alerts; Plus is an optional paid
 * plan, never started). "Create Account" takes the email first (Next), then the password.
 */
export default {
  kind: "signup",
  id: "drugs-com-signup",
  name: "Drugs.com",
  startUrl: "https://www.drugs.com/account/register/",
  allowedDomains: ["drugs.com"],
  category: "pharmacy",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, {
      // "Accept and continue" agrees to its terms on the step after the email.
      next: /^(next|accept and continue)$/i,
      // Its cookie notice (Accept and continue, Decline) covers the password step.
      beforePage: async ({ cdp }) => {
        await clickButtonIfShown(cdp, /^decline$/i, 1500);
      },
      submit: /^(create account|sign up|register|continue)$/i,
      signUp: true,
      maxSteps: 4,
    });
  },
} satisfies SignupAdapter;
