import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The sign-up form; the page's search box sits outside it. */
const FORM = "#submit-enrollment-form";

/**
 * Sonesta Travel Pass's "Create Account" page (sonesta.com/join-travel-pass) is one form: first
 * and last name and email. "By submitting this form I certify that I have read, understand, and
 * accept the Terms of Service and Privacy Statement" has no box. "Create Account" enrolls the
 * member; there is no password on the form: the site then shows "Please check your email to
 * activate your account", and the user sets a password from that email, so the saved password
 * isn't used here. No CAPTCHA or bot check showed on 4 loads. Osano's cookie banner is declined.
 */
export default {
  kind: "signup",
  id: "sonesta-signup",
  name: "Sonesta Travel Pass",
  startUrl: "https://www.sonesta.com/join-travel-pass",
  allowedDomains: ["sonesta.com"],
  async fill(ctx) {
    await declineCookies(ctx.cdp, { osano: true });
    // One page: "Create Account" enrolls the member.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^create account$/i,
      signUp: true,
      form: FORM,
      existingAccount: /\bthat email address is already enrolled\b/i,
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
