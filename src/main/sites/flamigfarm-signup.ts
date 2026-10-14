import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Flamig Farm (family farm, West Simsbury, Connecticut: farm shop and event tickets), on
 * WooCommerce. Its register page holds the log-in forms and "Register": email and one password (and
 * an off-screen anti-spam box, left empty); "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "flamigfarm-signup",
  name: "Flamig Farm",
  startUrl: "https://flamigfarm.com/my-account/?action=register",
  allowedDomains: ["flamigfarm.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = "form.register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
