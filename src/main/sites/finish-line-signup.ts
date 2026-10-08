import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Finish Line and JD Sports share one free STATUS rewards account. "Join Now" on Finish Line's
 * STATUS page opens its account.finishline.com form (name, birth date, email, phone, password),
 * ending in "Create Account", whose click enrolls in STATUS and agrees to its terms. The
 * register page can't be opened directly: it sends a fresh visitor home. Its reCAPTCHA checkbox
 * goes to the user before anything is filled.
 */
export default {
  kind: "signup",
  id: "finish-line-signup",
  name: "Finish Line, JD Sports",
  startUrl: "https://www.finishline.com/status",
  allowedDomains: ["finishline.com"],
  async fill(ctx) {
    await clickButton(ctx.cdp, /^join now$/i);
    // The form takes a moment to arrive; until then the page looks settled with nothing on it.
    await ctx.cdp.waitUntil(`location.hostname === "account.finishline.com" && !!document.querySelector('input[name="firstName"]')`, 30_000, "the create-account form");
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
