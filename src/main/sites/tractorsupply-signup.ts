import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";

/**
 * Tractor Supply signs in and creates accounts from one passwordless, email-first page
 * (/tsc/auth, "Sign in or create an account"). Continue looks the email up, which takes a
 * moment: a known one gets its sign-in choices ("Sign in with a code", "Sign in with password",
 * "Forgot password?"), a new one is emailed a 6-digit code at once ("Enter verification code"),
 * so even a test run emails a code. The code box goes to the user, or Gmail types the code from
 * the email (see SignupAdapter.emailed); the page's "Verify" creates
 * the account ("Back" returns to the email step and is never clicked; "Stay signed in" comes
 * ticked and is left). After that the site offers "Let's get your account set up" (a phone
 * number, verified by a texted code, or "Skip for now") and the free Neighbor's Club rewards
 * ("Join Neighbor's Club for free" or "Not now"); both are optional and left to the user. The
 * code page and what follows are mapped from the site's scripts, not seen: sending the email
 * starts the code. The cookie banner is answered with "Reject All".
 */
export default {
  kind: "signup",
  id: "tractorsupply-signup",
  name: "Tractor Supply",
  startUrl: "https://www.tractorsupply.com/tsc/auth",
  allowedDomains: ["tractorsupply.com"],
  testRunSideEffect: "emails you a verification code",
  emailed: { from: ["tractorsupply.com"] },
  async fill(ctx) {
    // The cookie banner covers the page until it is answered.
    await declineCookies(ctx.cdp, { timeoutMs: 15_000 });
    await ctx.cdp.waitFor('input[name="userInput"]', 30_000);
    return fillSteps(ctx, {
      next: /^continue$/i,
      submit: /^verify$/i,
      signUp: true,
      existingAccount: /\bsign in with (a code|password)\b|\bforgot password\?/i,
      maxSteps: 4,
    });
  },
} satisfies SignupAdapter;
