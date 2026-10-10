import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Duluth Trading's registration page (the sign-in page's "Create Account Now") asks for first
 * and last name, the email and a password (12 to 255 characters), with a "Keep me signed in"
 * box and an email-deals box, both left as they are. The form's "Create account" creates the
 * account; no box agrees to terms. The footer's email sign-up is a form of its own, so only the
 * registration form is filled. Its OneTrust cookie banner is answered with "Reject All".
 */
export default {
  kind: "signup",
  id: "duluthtrading-signup",
  name: "Duluth Trading Company",
  startUrl: "https://www.duluthtrading.com/register",
  allowedDomains: ["duluthtrading.com"],
  async fill(ctx) {
    // By its test id and the email box's id: the boxes lost their names in October 2026.
    const form = 'form[data-testid="registration-form"], form:has(#registration-email-field), form:has(input[name="registration-email-field"])';
    await ctx.cdp.waitFor(form, 30_000);
    await declineCookies(ctx.cdp, { oneTrust: true });
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
