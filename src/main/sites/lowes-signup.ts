import { DEEP } from "../cdp";
import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Lowe's free account (with MyLowe's Rewards) is made on /u/register/personal, the "Create a
 * Personal Account" page that the email-first sign-in sends a new email to. Starting there skips
 * that sign-in's email lookup, which an earlier attempt saw refused ("We're unable to sign you in
 * right now", the lookup answering 403). The form asks for email, first and last name, a mobile
 * number (required) and how to sign in: browsers with passkeys get "Use Passkey" or "Use
 * Password" first, and the run picks "Use Password", since the account is made with the saved
 * password (at least one letter and one number, no spaces, no character four times in a row).
 * "Remember my device" and "Sign up for text messages from Lowe's" are left as they are; the
 * texts box isn't required by the phone number. "Create Account" creates the account and, by the
 * click itself, agrees to the terms "including receiving marketing emails from Lowe's", with no
 * way to opt out. The run unticks only optional marketing boxes, so this is unchanged. The site
 * checks the email as it is typed ("This email address is already associated with a Lowe's
 * account. Please sign in."), scores the visit with invisible reCAPTCHA, and can ask to verify
 * the email or phone with a 6-digit code after the click, which the user enters.
 */
export default {
  kind: "signup",
  id: "lowes-signup",
  name: "Lowe's",
  startUrl: "https://www.lowes.com/u/register/personal",
  allowedDomains: ["lowes.com"],
  async fill(ctx) {
    const { cdp } = ctx;
    await cdp.waitFor('input[name="email"]', 30_000);
    const passwordShown = `(() => { ${DEEP} return deepAll('input[type="password"]').some(el => el.getClientRects().length > 0); })()`;
    if (!(await cdp.evaluate<boolean>(passwordShown))) await clickButton(cdp, /^use password\b/i, 10_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^create account$/i,
      signUp: true,
      existingAccount: /\bthis email address is already associated with a lowe'?s account\b/i,
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
