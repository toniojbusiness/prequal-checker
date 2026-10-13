import { clickButtonIfShown } from "../adapters/kit/popups";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Boutique Air's free account for bookings: its log-in page's "Sign up" shows the sign-up form
 * beside the sign-in one (never filled), with email and password twice. Its "Sign Up" makes it.
 */
export default {
  kind: "signup",
  id: "boutiqueair-signup",
  name: "Boutique Air",
  startUrl: "https://www.boutiqueair.com/login",
  allowedDomains: ["boutiqueair.com"],
  category: "travel",
  async fill(ctx) {
    await clickButtonIfShown(ctx.cdp, /^sign up$/i, 15_000);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form:has(input[name*="password_confirmation"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
