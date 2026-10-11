import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Chipotle (Chipotle Rewards), on its own site. Its create-account page is one form: first and
 * last name, email, password, mobile number, birthday and country, and switches to enroll in
 * Chipotle Rewards and to receive text offers (unticked if the site ticks the second). "Create
 * Account" creates the account. The cookie banner is declined first.
 */
export default {
  kind: "signup",
  id: "chipotle-signup",
  name: "Chipotle",
  startUrl: "https://www.chipotle.com/order/create-account",
  allowedDomains: ["chipotle.com"],
  async fill(ctx) {
    await declineCookies(ctx.cdp, { oneTrust: true });
    await ctx.cdp.waitFor('input[autocomplete="new-password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
