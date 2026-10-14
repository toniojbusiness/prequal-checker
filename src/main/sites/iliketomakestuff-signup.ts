import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * I Like To Make Stuff (the woodworking channel's shop of plans, tools and merch), on WooCommerce.
 * Its account page shows the log-in form and the register form under "Login" and "Register" tabs
 * (the Salient theme's), and `?tab=2` opens it on the register form: email and one password;
 * "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "iliketomakestuff-signup",
  name: "I Like To Make Stuff",
  startUrl: "https://shop.iliketomakestuff.com/my-account/?tab=2",
  allowedDomains: ["iliketomakestuff.com"],
  category: "retail-tools",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
