import { declineCookies } from "../adapters/kit/cookieBanner";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Mt. Hood Meadows, on its own site: "Create Account" with the email, an optional phone, the
 * password twice (letters and numbers, 7 or more), first and last name, birth date, an RFID number
 * (left empty) and the privacy box (ticked). Its button creates the free account.
 */
export default {
  kind: "signup",
  id: "skihood-signup",
  name: "Mt. Hood Meadows",
  startUrl: "https://www.skihood.com/auth/signup",
  allowedDomains: ["skihood.com"],
  category: "travel",
  async fill(ctx) {
    await declineCookies(ctx.cdp);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /create account/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
