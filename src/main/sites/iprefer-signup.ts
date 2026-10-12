import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * I Prefer Hotel Rewards (Preferred Hotels & Resorts), on its own sign-in (login.iprefer.com): the
 * first and last name, country, email, a password and optional promo and referral codes (left
 * empty). "JOIN & CONTINUE" creates the free loyalty account.
 */
export default {
  kind: "signup",
  id: "iprefer-signup",
  name: "I Prefer Hotel Rewards",
  startUrl: "https://iprefer.com/auth/login?returnTo=%2F&ui_locales=en&screen_hint=signup&audience=https://loyalty.ptgapis.com",
  allowedDomains: ["iprefer.com"],
  category: "travel",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^join & continue$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
