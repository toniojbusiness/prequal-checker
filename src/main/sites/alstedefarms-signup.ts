import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Alstede Farms (family farm market, Chester, New Jersey), on WooCommerce with Easy Login. Its
 * account page holds an inline log-in box whose "Sign Up" tab shows the sign-up form: email, first
 * and last name, the password twice and the terms box (ticked); "Sign Up" makes the account. The
 * same box is also in a hidden pop-up, left alone.
 */
export default {
  kind: "signup",
  id: "alstedefarms-signup",
  name: "Alstede Farms",
  startUrl: "https://www.alstedefarms.com/my-account/",
  allowedDomains: ["alstedefarms.com"],
  category: "retail-food",
  async fill(ctx) {
    const box = ".xoo-el-form-inline";
    const form = `${box} form.xoo-el-form-register`;
    // The sign-up form shows on its "Sign Up" tab, beside "Login".
    await ctx.cdp.click(`${box} li.xoo-el-reg-tgr`, 30_000);
    await ctx.cdp.waitFor(`${form} input[name="xoo_el_reg_pass_again"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
