import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { closeOfferPopup } from "../adapters/kit/overlays";

/**
 * Skechers' login page opens on its "Create Account" tab with ?action=register: first and last
 * name, email, mobile phone and password, then an email-offers box the site ticks itself, which
 * is unticked, and a text-offers box, left as it is. "Join Now" creates the free Skechers Plus
 * account and agrees to the terms by the click itself. The newsletter box in the page footer
 * has its own "Sign Up" button, which is never clicked.
 */
export default {
  kind: "signup",
  id: "skechers-signup",
  name: "Skechers",
  startUrl: "https://www.skechers.com/login/?action=register",
  allowedDomains: ["skechers.com"],
  platform: "sfcc",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="dwfrm_profile_customer_firstname"]', 30_000);
    await closeOfferPopup(ctx);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^join now$/i, signUp: true, form: 'form:has([name="dwfrm_profile_customer_firstname"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
