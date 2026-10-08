import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Under Armour's sign-in page (its Okta login at login.shop.underarmour.com) has a "Create
 * Account" button that swaps in the "Join Armour Access" form: email and password only. Its
 * own button also reads "Create Account" and agrees to the terms by the click itself. Armour
 * Access, the loyalty program, is free.
 */
export default {
  kind: "signup",
  id: "under-armour-signup",
  name: "Under Armour",
  // Redirects to the Okta sign-in page.
  startUrl: "https://www.underarmour.com/en-us/login",
  allowedDomains: ["underarmour.com"],
  async fill(ctx) {
    await clickButton(ctx.cdp, /^create account$/i, 30_000);
    // The sign-in form's email box is "identifier"; the join form's is this one.
    await ctx.cdp.waitFor('input[name="userProfile.email"]', 15_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
