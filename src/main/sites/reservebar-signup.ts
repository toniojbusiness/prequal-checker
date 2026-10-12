import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { closeOfferPopup } from "../adapters/kit/overlays";

/**
 * ReserveBar's own site (spirits and wine, 21 and over): its sign-up page, drawn by script, asks
 * first and last name, email and a password twice; "Sign up" makes the account. The footer's
 * "Sign up for emails" joins the mailing list from its own form and is never clicked. Attentive's
 * text-offers pop-up can open over the page.
 */
export default {
  kind: "signup",
  id: "reservebar-signup",
  name: "ReserveBar",
  startUrl: "https://www.reservebar.com/signup",
  allowedDomains: ["reservebar.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = 'form:has(input[name="confirmPassword"])';
    await ctx.cdp.waitFor(form, 30_000);
    await closeOfferPopup(ctx);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
