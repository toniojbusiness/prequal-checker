import { clickButtonIfShown } from "../adapters/kit/popups";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Marshall Dry Goods (fabric store), on WooCommerce. Its account page holds the sign-in form and,
 * beside it, the register form: email and one password; "Create Account" makes the account. Its
 * newsletter pop-up is answered "No, thanks". The page's reCAPTCHA is invisible.
 */
export default {
  kind: "signup",
  id: "marshalldrygoods-signup",
  name: "Marshall Dry Goods",
  startUrl: "https://marshalldrygoods.com/my-account/",
  allowedDomains: ["marshalldrygoods.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    await clickButtonIfShown(ctx.cdp, /^no,? thanks$/i, 3000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
