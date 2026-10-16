import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Trans Student Educational Resources (a youth-led education nonprofit's resources and shop), on WooCommerce. Its account page holds the log-in form and, beside it,
 * "Register": a username (the profile's), the email and one password; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "transstudent-signup",
  name: "Trans Student Educational Resources",
  startUrl: "https://transstudent.org/my-account/",
  allowedDomains: ["transstudent.org"],
  category: "education",
  async fill(ctx) {
    const form = "form.woocommerce-form-register, form.register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
