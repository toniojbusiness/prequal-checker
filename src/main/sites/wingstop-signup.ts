import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Wingstop (Club Wingstop), on its own site: "Join Club Wingstop" with the first and last name,
 * email, an optional phone, a password, an optional birthday and the terms box (ticked). "Create
 * Account" creates the free rewards account.
 */
export default {
  kind: "signup",
  id: "wingstop-signup",
  name: "Wingstop (Club Wingstop)",
  startUrl: "https://www.wingstop.com/account/signup",
  allowedDomains: ["wingstop.com"],
  category: "dining",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
