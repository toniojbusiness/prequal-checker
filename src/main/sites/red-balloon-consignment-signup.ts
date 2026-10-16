import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Red Balloon Consignment Shop (a children's consignment shop, Wellington, Florida), on WooCommerce. Its account page holds the log-in form and, beside it,
 * "Register": email and one password; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "red-balloon-consignment-signup",
  name: "Red Balloon Consignment Shop",
  startUrl: "https://www.shopredballoon.com/my-account/",
  allowedDomains: ["shopredballoon.com"],
  category: "retail-kids",
  async fill(ctx) {
    const form = "form.woocommerce-form-register, form.register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
