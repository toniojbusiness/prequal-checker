import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Philippe The Original (the Los Angeles French-dip deli since 1908; its online shop account), on
 * WooCommerce with XootiX's login plugin: its register page's "Sign Up" tab and form asks the email, the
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
    // The plugin's form opens on its Login tab; its "Sign Up" tab shows the register form.
    await ctx.cdp.waitFor('[data-tab="register"]', 30_000);
    if (!(await ctx.cdp.exists('input[name="xoo_el_reg_pass_again"]'))) await ctx.cdp.click('[data-tab="register"]');
    await ctx.cdp.waitFor('input[name="xoo_el_reg_pass_again"]', 15_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
