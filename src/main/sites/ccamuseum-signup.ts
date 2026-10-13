import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = "form.woocommerce-form-register, form.register";

/**
 * The Chinese American Museum of Chicago (CAMOC), on WooCommerce: its My Account page's Register
 * form asks the email and a password; "Register" makes the shop and event account.
 */
export default {
  kind: "signup",
  id: "ccamuseum-signup",
  name: "Chinese American Museum of Chicago",
  startUrl: "https://ccamuseum.org/my-account/",
  allowedDomains: ["ccamuseum.org"],
  category: "entertainment",
  async fill(ctx) {
    await ctx.cdp.waitFor(FORM, 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
