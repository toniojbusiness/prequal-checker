import { clickButtonIfShown } from "../adapters/kit/popups";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = "form.woocommerce-form-register, form.register";

/**
 * Hatfield-McCoy Trails' free account (off-road trail permits, West Virginia; permits are bought
 * separately), on WooCommerce: its My Account page's register form asks email, password twice,
 * first and last name, phone and address. "Register" makes it. Its notice is dismissed first where
 * it shows.
 */
export default {
  kind: "signup",
  id: "hatfieldmccoy-signup",
  name: "Hatfield-McCoy Trails",
  startUrl: "https://trailsheaven.com/trail-permit/shop/my-account/",
  allowedDomains: ["trailsheaven.com"],
  category: "travel",
  async fill(ctx) {
    await clickButtonIfShown(ctx.cdp, /^dismiss$/i, 6_000);
    await ctx.cdp.waitFor(FORM, 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
