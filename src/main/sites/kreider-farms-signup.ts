import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Kreider Farms (a dairy farm, ice cream maker and farm store, Manheim, Pennsylvania), on
 * WooCommerce. Its WPConsent cookie banner is answered "Reject"; its account page holds the log-in
 * form and, beside it, "Register": a username (the profile's), the email and one password;
 * "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "kreider-farms-signup",
  name: "Kreider Farms",
  startUrl: "https://www.kreiderfarms.com/my-account/",
  allowedDomains: ["kreiderfarms.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = "form.woocommerce-form-register, form.register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    await declineCookies(ctx.cdp, { reject: /^reject$/i });
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
