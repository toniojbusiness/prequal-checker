import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Portacool (portable evaporative coolers, Texas), on WooCommerce. Its account page holds the
 * sign-in form and a "New Customer" panel whose "Next Step" shows "Create Your Account": first
 * and last name, email, phone, street address (the second line left empty), city, state, ZIP and
 * the password twice; "Create Account" makes the account (no code is texted to the phone).
 */
export default {
  kind: "signup",
  id: "portacool-signup",
  name: "Portacool",
  startUrl: "https://www.portacool.com/my-account/",
  allowedDomains: ["portacool.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.click("button.show-register-form", 30_000);
    await ctx.cdp.waitFor(`${form} input#billing_postcode`, 30_000);
    const run = withPasswordRule(
      ctx,
      /^(?=.*[A-Z])(?=.*[a-z])(?=.*\d)(?=.*[!@#$%^&*]).{12,}$/,
      "Portacool takes only passwords of 12 or more characters with an upper and a lower case letter, a digit and one of !@#$%^&*",
    );
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
