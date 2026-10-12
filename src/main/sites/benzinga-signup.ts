import { clickButtonIfShown } from "../adapters/kit/popups";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Benzinga (market news), on its own site: its login page in register mode asks the email, a
 * password and the terms box (ticked), under an invisible reCAPTCHA badge (no box). "REGISTER"
 * creates the free account; paid research is optional, never started.
 */
export default {
  kind: "signup",
  id: "benzinga-signup",
  name: "Benzinga",
  startUrl: "https://www.benzinga.com/login",
  allowedDomains: ["benzinga.com"],
  category: "entertainment",
  async fill(ctx) {
    // The page can open on its Login side, with a "Create Account" switch.
    await clickButtonIfShown(ctx.cdp, /^(create account|register)$/i, 10_000);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^(register|create account)$/i,
      signUp: true,
      // An offer pop-up can come up over the form.
      beforePage: async ({ cdp }) => {
        await clickButtonIfShown(cdp, /^no thanks$/i, 1000);
      },
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
