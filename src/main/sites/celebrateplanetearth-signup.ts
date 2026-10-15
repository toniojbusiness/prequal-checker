import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Celebrate Planet Earth (the Earth's Birthday Project's children's science programs), on
 * WooCommerce: My Account's Register form asks the email and a password (its AutomateWoo opt-in box
 * left unticked); "Register" creates the account. The Log in form beside it is never filled.
 */
export default {
  kind: "signup",
  id: "celebrateplanetearth-signup",
  name: "Celebrate Planet Earth",
  startUrl: "https://celebrateplanetearth.org/my-account/",
  allowedDomains: ["celebrateplanetearth.org"],
  category: "education",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} #reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
