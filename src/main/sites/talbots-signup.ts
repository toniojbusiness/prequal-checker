import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { closeOfferPopup } from "../adapters/kit/overlays";

/**
 * Talbots' create-account page is one form: first and last name, the email and password twice
 * each, an optional birthday month, and an address (only its state marked required), ending in
 * "CREATE ACCOUNT". The Talbots credit card box and the Classic Awards choice ("Please sign me
 * up", "Yes, I am a Classic Awards Program member", "No thanks") are optional and left as they
 * are. The footer's email alerts box is required for its own form, so the scan is kept to the
 * account form. A text-offers pop-up covers the page a few seconds after it loads. The site's
 * bot protection turns away some browsers outright ("Access to this page has been denied").
 */
export default {
  kind: "signup",
  id: "talbots-signup",
  name: "Talbots",
  startUrl: "https://www.talbots.com/register",
  allowedDomains: ["talbots.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="dwfrm_profile_customer_firstname"]', 30_000);
    await closeOfferPopup(ctx);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^create account$/i,
      signUp: true,
      form: 'form:has(input[name="dwfrm_profile_customer_email"])',
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
