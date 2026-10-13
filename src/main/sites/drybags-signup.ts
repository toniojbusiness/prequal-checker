import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Watershed Drybags (waterproof dry bags), on WooCommerce. Its account page holds the log-in form
 * and, beside it, "Register": email and one password; "Register" makes the account. Its consent
 * dialog is answered "Deny".
 */
export default {
  kind: "signup",
  id: "drybags-signup",
  name: "Watershed Drybags",
  startUrl: "https://www.drybags.com/my-account/",
  allowedDomains: ["drybags.com"],
  category: "retail-sports",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    await declineCookies(ctx.cdp, { reject: /^deny$/i });
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
