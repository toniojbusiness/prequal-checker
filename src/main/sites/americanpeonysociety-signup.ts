import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * American Peony Society (peony growers' society), on WooCommerce. Its account page's "Register"
 * form asks the email and one password; "Register" makes the free account. Memberships are sold
 * separately in the same store.
 */
export default {
  kind: "signup",
  id: "americanpeonysociety-signup",
  name: "American Peony Society",
  startUrl: "https://americanpeonysociety.org/my-account/?create_account=true",
  allowedDomains: ["americanpeonysociety.org"],
  category: "education",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
