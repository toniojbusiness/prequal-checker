import { clickButtonIfShown } from "../adapters/kit/popups";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Books N Things Warehouse (books and magazines), on WooCommerce. Its account page holds the log-in
 * form and, beside it, "Register": a username (the profile's), email, one password and a newsletter
 * box, unticked if the site ticks it; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "booksnthingswarehouse-signup",
  name: "Books N Things Warehouse",
  startUrl: "https://www.booksnthingswarehouse.com/my-account/",
  allowedDomains: ["booksnthingswarehouse.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    // Its register form is folded under a "Register" button until that is clicked.
    await clickButtonIfShown(ctx.cdp, /^register$/i, 5000);
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
