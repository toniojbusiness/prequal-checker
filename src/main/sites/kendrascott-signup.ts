import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { clickLink } from "../adapters/kit/links";
import { closeOfferPopup } from "../adapters/kit/overlays";

/**
 * A free Kendra Scott account is a KS Insider membership. The sign-in page (/login) has a
 * "Create Account" tab beside "Sign In"; the tab swaps the sign-in form for the registration
 * form on the same address. Every field there is required: email, password (8 or more
 * characters), first and last name, ZIP code and the birth month (a radio button per month, for
 * the birthday gift), then "Add me to the email list.", which the site ticks itself and the run
 * unticks. "Create Account" sits below the form, outside it; its click creates the account and
 * agrees to the Terms & Conditions. Club Kendra, the paid VIP membership Insiders may join, is
 * offered only afterwards and never started. Attentive's text-offers pop-up opens over the page
 * and covers the tabs.
 */
export default {
  kind: "signup",
  id: "kendrascott-signup",
  name: "Kendra Scott",
  startUrl: "https://www.kendrascott.com/login",
  allowedDomains: ["kendrascott.com"],
  platform: "sfcc",
  async fill(ctx) {
    await ctx.cdp.waitFor("#create-account-tab", 30_000);
    await closeOfferPopup(ctx);
    await clickLink(ctx.cdp, /^create account$/i);
    await ctx.cdp.waitFor('input[name="dwfrm_profile_customer_postalCode"]', 15_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
