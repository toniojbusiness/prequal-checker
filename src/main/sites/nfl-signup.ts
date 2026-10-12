import { declineCookies } from "../adapters/kit/cookieBanner";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * NFL Account, on its own sign-in (id.nfl.com): "One Account is All You Need" is one form with the
 * email, the password, first and last name, date of birth, country, an optional ZIP and the
 * language. "Create Account" creates the free account (subscriptions are optional, never started).
 * The date of birth is a MUI date picker of month, day and year sections, which the filler types
 * part by part.
 */
export default {
  kind: "signup",
  id: "nfl-signup",
  name: "NFL Account",
  startUrl: "https://id.nfl.com/account/sign-up",
  allowedDomains: ["nfl.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    // Its OneTrust banner covers the form until it is answered.
    await declineCookies(ctx.cdp, { oneTrust: true });
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
