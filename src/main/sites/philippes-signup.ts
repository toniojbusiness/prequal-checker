import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Philippe The Original (the Los Angeles French-dip deli since 1908; its online shop account), on
 * WooCommerce with XootiX's login plugin: its register page's "Sign Up" form asks the email, the
 * first and last name, the password twice and the required terms box (ticked); "Sign Up" creates
 * the account. The plugin's sign-in form is never filled.
 */
export default {
  kind: "signup",
  id: "philippes-signup",
  name: "Philippe The Original",
  startUrl: "https://philippes.com/register/",
  allowedDomains: ["philippes.com"],
  category: "dining",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="xoo_el_reg_pass_again"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
