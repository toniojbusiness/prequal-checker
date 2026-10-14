import { closeOfferPopup } from "../adapters/kit/overlays";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Maple Block Meat Co. (butcher and smokehouse, Culver City), on WooCommerce: its account page's register form takes the email and a password; "Register" creates the account. */
export default {
  kind: "signup",
  id: "mapleblockmeat-signup",
  name: "Maple Block Meat Co.",
  startUrl: "https://mapleblockmeat.com/my-account/",
  allowedDomains: ["mapleblockmeat.com"],
  category: "retail-food",
  async fill(ctx) {
    // WooCommerce's register form, the one whose button is named "register".
    const form = 'form:has([name="register"])';
    await ctx.cdp.waitFor(form, 30_000);
    await closeOfferPopup(ctx, 4000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
