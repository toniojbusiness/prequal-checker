import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Wienerschnitzel (Wiener Lovers' Club), on its own site: a rewards enrollment, no password, from
 * the first and last name, email, mobile number, birthday, a yes/no question and ZIP, under an
 * invisible reCAPTCHA badge (no box). "Sign-Up" enrolls; a confirmation comes by email.
 */
export default {
  kind: "signup",
  id: "wienerschnitzel-signup",
  name: "Wienerschnitzel (Wiener Lovers' Club)",
  startUrl: "https://www.wienerschnitzel.com/join/",
  allowedDomains: ["wienerschnitzel.com"],
  category: "dining",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign-up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
