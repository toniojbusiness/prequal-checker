import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Atlanta Photography Group (photography gallery and education nonprofit, Atlanta), on WooCommerce:
 * My Account's Register form asks the email and a password; "Register" creates the account. The Log
 * in form beside it is never filled.
 */
export default {
  kind: "signup",
  id: "atlantaphotographygroup-signup",
  name: "Atlanta Photography Group",
  startUrl: "https://atlantaphotographygroup.org/my-account/",
  allowedDomains: ["atlantaphotographygroup.org"],
  category: "education",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} #reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
