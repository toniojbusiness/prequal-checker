import { clickButtonIfShown } from "../adapters/kit/popups";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Distiller (spirits ratings community), on its own site: a free account from the email, a
 * username, a password and an offers box (unticked), under an invisible reCAPTCHA badge (no box).
 * "Sign up" creates it.
 */
export default {
  kind: "signup",
  id: "distiller-signup",
  name: "Distiller",
  startUrl: "https://distiller.com/users/sign_up",
  allowedDomains: ["distiller.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    // Its cookie notice holds the keyboard focus until it is answered.
    await clickButtonIfShown(ctx.cdp, /^cancel close cookie notification$/i, 10_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
