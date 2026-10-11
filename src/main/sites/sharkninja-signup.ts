import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Shark and Ninja share one SharkNinja account: ninjakitchen.com and sharkclean.com both
 * redirect to sharkninja.com, whose sign-in and /register pages serve both brands. The register
 * page is one form: first and last name, email, a password (at least 8 characters with a lower
 * and an upper case letter, a number and a symbol), and "Yes. I'd like to receive special
 * offers ... from SharkNinja and its affiliated brands", left as it is. "Create account" stays
 * greyed out until the form is valid, then creates the account. The page loads reCAPTCHA
 * Enterprise in the background (render=<site key>), which asks nothing. The footer's
 * newsletter box (with a required terms box of its own) and a "Sign me up" pop-up form sit
 * outside the form. The Cookiebot banner is answered with "Reject All".
 */
export default {
  kind: "signup",
  id: "sharkninja-signup",
  name: "SharkNinja (Shark, Ninja)",
  startUrl: "https://www.sharkninja.com/register",
  allowedDomains: ["sharkninja.com"],
  platform: "sfcc",
  async fill(ctx) {
    const form = 'form[name="dwfrm_profile"]';
    await ctx.cdp.waitFor(form, 30_000);
    await declineCookies(ctx.cdp);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
