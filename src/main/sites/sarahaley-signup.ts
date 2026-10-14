import { closeOfferPopup } from "../adapters/kit/overlays";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Sara Haley (pregnancy and postnatal workout videos and apparel), on WooCommerce: its account page's register form takes the email and a password; "Register" creates the account. Its free-workouts pop-up is closed first. */
export default {
  kind: "signup",
  id: "sarahaley-signup",
  name: "Sara Haley",
  startUrl: "https://sarahaley.com/my-account/",
  allowedDomains: ["sarahaley.com"],
  category: "retail-sports",
  async fill(ctx) {
    // WooCommerce's register form, the one whose button is named "register".
    const form = 'form:has([name="register"])';
    await ctx.cdp.waitFor(form, 30_000);
    await closeOfferPopup(ctx, 4000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
