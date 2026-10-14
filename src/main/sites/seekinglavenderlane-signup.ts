import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Seeking Lavender Lane (European farmhouse home decor shop), on WooCommerce. Its account page holds
 * the log-in form and, beside it, "Register": email and one password; "Register" makes the
 * account. Its cookie notice is answered "Reject".
 */
export default {
  kind: "signup",
  id: "seekinglavenderlane-signup",
  name: "Seeking Lavender Lane",
  startUrl: "https://seekinglavenderlane.com/my-account/",
  allowedDomains: ["seekinglavenderlane.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    await declineCookies(ctx.cdp, { reject: /^reject$/i });
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
