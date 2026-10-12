import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Papa John's own site (Papa Rewards): its create-account page asks first and last name, email,
 * a phone with its country (unmarked, but refused empty: "Phone Number" is flagged), a password
 * and an optional birth month and day; the text-deals box is left unticked. "Create Account" makes the account. Its cookie banner is
 * answered "Only Required".
 */
export default {
  kind: "signup",
  id: "papajohns-signup",
  name: "Papa John's",
  startUrl: "https://www.papajohns.com/order/create-account",
  allowedDomains: ["papajohns.com"],
  category: "dining",
  async fill(ctx) {
    const form = 'form:has(input[name="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    await declineCookies(ctx.cdp, { reject: /^only required$/i });
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
