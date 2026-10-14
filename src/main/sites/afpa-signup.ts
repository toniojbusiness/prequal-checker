import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * AFPA's free account (American Fitness Professionals & Associates; courses are paid separately),
 * on WooCommerce: its Register form beside the log-in one asks first and last name, email and
 * password, its updates box left unticked. "Register" makes it.
 */
export default {
  kind: "signup",
  id: "afpa-signup",
  name: "AFPA",
  startUrl: "https://www.afpafitness.com/my-account/",
  allowedDomains: ["afpafitness.com"],
  category: "education",
  async fill(ctx) {
    await ctx.cdp.waitFor("form.woocommerce-form-register, form.register", 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: "form.woocommerce-form-register, form.register", maxSteps: 2 });
  },
} satisfies SignupAdapter;
