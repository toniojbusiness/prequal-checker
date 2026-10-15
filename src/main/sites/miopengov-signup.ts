import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The Michigan Coalition for Open Government (open-government and FOIA education nonprofit), on
 * WooCommerce: My Account's Register form asks the email and a password; "Register" creates the
 * account. The Log in form beside it is never filled.
 */
export default {
  kind: "signup",
  id: "miopengov-signup",
  name: "Michigan Coalition for Open Government",
  startUrl: "https://miopengov.org/my-account/",
  allowedDomains: ["miopengov.org"],
  category: "education",
  async fill(ctx) {
    const form = "form.register";
    await ctx.cdp.waitFor(`${form} #reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
