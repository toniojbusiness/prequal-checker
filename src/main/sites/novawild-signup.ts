import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = "form.woocommerce-form-register, form.register";

/**
 * NOVA Wild (Gainesville, Virginia), on WooCommerce: its My Account page's Register form asks only
 * the email; "Register" makes the shop and ticket account and emails a link to set the password,
 * which Gmail opens in the panel, and its page takes the saved one. The newsletter box lower on the page is never filled.
 */
export default {
  kind: "signup",
  id: "novawild-signup",
  name: "NOVA Wild",
  startUrl: "https://novawild.org/my-account/",
  allowedDomains: ["novawild.org"],
  category: "entertainment",
  emailed: { from: ["novawild.org"], link: "novawild.org", setPassword: /^(save|set|reset)( (the )?password)?$/i },
  async fill(ctx) {
    await ctx.cdp.waitFor(FORM, 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
