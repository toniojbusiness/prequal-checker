import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = "form.woocommerce-form-register, form.register";

/**
 * German-American Heritage Foundation of the USA, on WooCommerce: its My Account page's Register
 * form (beside the log-in form, never filled) asks first and last name and email; "Register" makes
 * the account and emails a link to set the password, which Gmail opens in the panel, and its page
 * takes the saved one.
 */
export default {
  kind: "signup",
  id: "gahmusa-signup",
  name: "German-American Heritage Foundation of the USA",
  startUrl: "https://gahmusa.org/my-account/",
  allowedDomains: ["gahmusa.org"],
  category: "entertainment",
  emailed: { from: ["gahmusa.org"], link: "gahmusa.org", setPassword: /^(save|set|reset)( (the )?password)?$/i },
  async fill(ctx) {
    await ctx.cdp.waitFor(FORM, 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
