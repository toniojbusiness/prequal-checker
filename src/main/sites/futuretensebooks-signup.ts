import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Future Tense Books (independent literary press, Portland, Oregon), on WooCommerce: My Account's
 * Register form asks the email and a password (its Mailchimp newsletter box left unticked);
 * "Register" creates the account. The Log in form beside it is never filled.
 */
export default {
  kind: "signup",
  id: "futuretensebooks-signup",
  name: "Future Tense Books",
  startUrl: "https://futuretensebooks.com/my-account/",
  allowedDomains: ["futuretensebooks.com"],
  category: "retail-print",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} #reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
