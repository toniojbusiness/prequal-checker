import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Annie Meyer Artwork (an artist's gallery and prints, Portland, Oregon), on WooCommerce. Its account page holds the log-in form and, beside it, "Register": email and one password; "Register" makes the account. The theme's header log-in form is never filled.
 */
export default {
  kind: "signup",
  id: "annie-meyer-artwork-signup",
  name: "Annie Meyer Artwork",
  startUrl: "https://anniemeyerartwork.com/my-account/",
  allowedDomains: ["anniemeyerartwork.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
