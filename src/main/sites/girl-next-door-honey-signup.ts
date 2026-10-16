import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Girl Next Door Honey (San Diego beekeeping, honey and classes), on WooCommerce. Its account page holds the log-in form and, beside it,
 * "Register": email and one password, beside a newsletter box (unticked); "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "girl-next-door-honey-signup",
  name: "Girl Next Door Honey",
  startUrl: "https://girlnextdoorhoney.com/my-account/",
  allowedDomains: ["girlnextdoorhoney.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = "form.woocommerce-form-register, form.register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
