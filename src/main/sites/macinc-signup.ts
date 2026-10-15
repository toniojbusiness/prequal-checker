import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * MAC Inc (Maintaining Active Citizens, the area agency on aging of Salisbury, Maryland), on
 * WooCommerce: My Account's Register form asks the email and a password; "Register" creates the
 * account. The Log in form beside it is never filled.
 */
export default {
  kind: "signup",
  id: "macinc-signup",
  name: "MAC Inc",
  startUrl: "https://macinc.org/my-account/",
  allowedDomains: ["macinc.org"],
  category: "services",
  async fill(ctx) {
    const form = "form.register";
    await ctx.cdp.waitFor(`${form} #reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
