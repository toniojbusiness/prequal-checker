import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";

/**
 * Smashburger, on its own site. Its create-account page is one form: first and last name,
 * email, phone, a birthday month and day, a password, and a marketing-texts box (unticked).
 * "Create an Account" creates the rewards account. The cookie banner is declined first.
 */
export default {
  kind: "signup",
  id: "smashburger-signup",
  name: "Smashburger",
  startUrl: "https://smashburger.com/create-account",
  allowedDomains: ["smashburger.com"],
  async fill(ctx) {
    await declineCookies(ctx.cdp, { reject: /^decline$/i });
    await ctx.cdp.waitFor('input[name="FirstName"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form: 'form:has(input[name="FirstName"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
