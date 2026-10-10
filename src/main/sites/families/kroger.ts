import { clickLink } from "../../adapters/kit/links";
import { fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/** The "Step N of M" line of a step before the last (M isn't N), and of the last step. */
const BEFORE_LAST_STEP = /\bstep (\d+) of (?!\1\b)\d+\b/i;
const LAST_STEP = /\bstep (\d+) of \1\b/i;

/**
 * The Kroger Co.'s banners sign in on one Azure AD B2C tenant at login.kroger.com (policy
 * b2c_1a__ciam_signin_signup), each with its own branding. A banner's /signin redirects there,
 * to "Sign in to your existing <banner> account", whose "Create an Account" link opens a
 * numbered sign-up journey ("Step 1 of 6" for Kroger and Fred Meyer, "Step 1 of 8" for Harris
 * Teeter). Step 1 is the email alone: "Send Verification Code" emails a one-time code, which the
 * user enters. The steps after it (password, name, and whatever the banner asks, such as a
 * Shopper's Card or a preferred store) are unseen here, since reaching them takes the code.
 *
 * Step 1 keeps its code box hidden until the code is sent; once it shows, it goes to the user,
 * and "Verify Code" sends the code they typed on. B2C's own button on each step reads
 * "Continue", the last step's too, so the buttons that move on count only before the last step
 * of the "Step N of M" the page shows, and "Continue" (or "Create Account") creates the account
 * on the last one. A step without that line gets neither, so its button goes to the user rather
 * than risk creating the account. Gmail reads the code (see SignupAdapter.emailed) from the
 * banner's domain or Kroger's and types it into the six "Digit N of 6" boxes, and their "Verify"
 * (once "Verify Code") sends it in.
 */
export function krogerSignup(id: string, name: string, domain: string): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://www.${domain}/signin`,
    allowedDomains: domain === "kroger.com" ? [domain] : [domain, "kroger.com"],
    testRunSideEffect: "emails you a verification code",
    // Kroger's own code comes from its mailing domain, krogermail.com (e.krogermail.com).
    emailed: { from: domain === "kroger.com" ? [domain, "krogermail.com"] : [domain, "kroger.com", "krogermail.com"], confirm: /^verify( code)?$/i },
    async fill(ctx) {
      // The sign-in page takes a few seconds to load from login.kroger.com.
      await clickLink(ctx.cdp, /^create an account$/i, 45_000);
      return fillSteps(ctx, {
        next: /^(send verification code|verify code|continue|next)$/i,
        nextOnlyIfText: BEFORE_LAST_STEP,
        skip: /^skip( for now)?$/i,
        submit: /^(create (an )?account|continue)$/i,
        submitOnlyIfText: LAST_STEP,
        signUp: true,
        maxSteps: 10,
      });
    },
  };
}
