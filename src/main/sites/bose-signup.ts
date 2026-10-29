import { clickLink } from "../adapters/kit/links";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Text only the registration step shows: its terms box's label, set by Bose's page script. */
const REGISTRATION = /\bi agree to the bose privacy policy\b/i;

/**
 * My Bose accounts are kept by Bose's Azure AD B2C sign-in (myboseid.bose.com), which
 * bose.com/login?oauthProvider=Azure-AD-B2C opens on "Sign In or Join My Bose": "Tell us your
 * email address" and "NEXT" (the Facebook, Apple, G-Suite and Office 365 sign-ins are never
 * clicked). Only that step has been seen; the rest is mapped from the page script
 * (main.static.aad.prod.b2c.aws.bose.com/assets/js/main.js) and its English wording:
 * - A known email goes to the sign-in step ("We found your account"), which ends the run.
 * - A new email gets "You will need to verify your email in order to create an account": "Send
 *   verification code" emails a code, valid for 5 minutes, so even a test run emails one. Its
 *   box goes to the user, or Gmail types the code from the email (see SignupAdapter.emailed),
 *   and "Next" checks it and moves on by itself.
 * - The registration step ("All the fields are required"): first and last name, a password and
 *   the password again, possibly a country, an "I agree to the Bose Privacy Policy & Terms of
 *   Use" box, which is ticked (the create button stays greyed out until it is), and "Yes, I would
 *   like to receive Bose emails and communications", which the script ticks for US visitors and
 *   which is unticked. Its button's wording is the B2C policy's own, not in the script;
 *   "Continue" and "Create" are the B2C defaults. Step buttons are never clicked there, so a differently worded create button ends
 *   the run on that page rather than creating the account.
 */
export default {
  kind: "signup",
  id: "bose-signup",
  name: "Bose",
  startUrl: "https://www.bose.com/login?oauthProvider=Azure-AD-B2C",
  allowedDomains: ["bose.com"],
  testRunSideEffect: "emails you a verification code",
  emailed: { from: ["bose.com"] },
  async fill(ctx) {
    await ctx.cdp.waitFor("input#email, input[name='Email']", 30_000);
    // Since October 2026 the first page is the sign-in itself (email and password), with "Create
    // account using your email" below it for a new one.
    await clickLink(ctx.cdp, /^create account using your email$/i, 5000).catch((err) => {
      if (err instanceof DOMException && err.name === "AbortError") throw err;
    });
    return fillSteps(ctx, {
      next: /^(next|send verification code)$/i,
      submit: /^(continue|create)$/i,
      // The registration step's button is the create button; nothing else is.
      nextOnlyIfText: /^(?![\s\S]*\bi agree to the bose privacy policy\b)/i,
      submitOnlyIfText: REGISTRATION,
      signUp: true,
      existingAccount: /\bwe found your account\b/i,
      blockers: [{ selector: "#verificationCode", what: "the code Bose emailed you", emailed: true }],
      maxSteps: 6,
    });
  },
} satisfies SignupAdapter;
