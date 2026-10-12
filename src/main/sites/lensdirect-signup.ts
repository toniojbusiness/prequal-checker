import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { closeOfferPopup } from "../adapters/kit/overlays";

/**
 * LensDirect's own site: its register page, drawn by script, asks first and last name, email
 * and a password twice, each box known only by its placeholder; "CREATE MY ACCOUNT" makes the
 * account. Attentive's text-offers pop-up can open over the page.
 */
export default {
  kind: "signup",
  id: "lensdirect-signup",
  name: "LensDirect",
  startUrl: "https://www.lensdirect.com/user/register",
  allowedDomains: ["lensdirect.com"],
  category: "vision",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    await closeOfferPopup(ctx);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create my account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
