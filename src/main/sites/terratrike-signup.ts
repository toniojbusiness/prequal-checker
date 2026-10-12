import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * TerraTrike's WooCommerce store: its register form beside the sign-in form (email and password),
 * with an invisible reCAPTCHA (no box); "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "terratrike-signup",
  name: "TerraTrike",
  startUrl: "https://www.terratrike.com/my-account/",
  allowedDomains: ["terratrike.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form.woocommerce-form-register input[type="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: 'form.woocommerce-form-register', maxSteps: 2 });
  },
} satisfies SignupAdapter;
