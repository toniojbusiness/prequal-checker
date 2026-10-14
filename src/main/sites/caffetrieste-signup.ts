import { closeOfferPopup } from "../adapters/kit/overlays";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Caffe Trieste (coffee roaster, San Francisco), on WooCommerce: its account page's register form takes the email and a password; "Register" creates the account. */
export default {
  kind: "signup",
  id: "caffetrieste-signup",
  name: "Caffe Trieste",
  startUrl: "https://caffetrieste.com/my-account",
  allowedDomains: ["caffetrieste.com"],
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
