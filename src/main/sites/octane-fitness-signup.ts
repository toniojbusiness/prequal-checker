import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = "form.woocommerce-form-register, form.register";

/**
 * Octane Fitness (home ellipticals and fitness equipment), its US shop on WooCommerce: the My
 * Account page's Register form (beside the sign-in form, never filled) asks a username (the
 * profile's) and the email, beside a newsletter box (unticked); "Create Account" makes the account
 * and emails a link to set the password, which Gmail opens in the panel, and its page takes the
 * saved one.
 */
export default {
  kind: "signup",
  id: "octane-fitness-signup",
  name: "Octane Fitness",
  startUrl: "https://shop.octanefitness.com/my-account/",
  allowedDomains: ["octanefitness.com"],
  category: "fitness",
  emailed: { from: ["octanefitness.com"], link: "octanefitness.com", setPassword: /^(save|set|reset)( (the )?password)?$/i },
  async fill(ctx) {
    await ctx.cdp.waitFor(FORM, 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
