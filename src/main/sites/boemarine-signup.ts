import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * BOE Marine (marine electronics and outfitting), on Odoo: email, the name in one box and the
 * password twice; "Sign up" makes the account.
 */
export default {
  kind: "signup",
  id: "boemarine-signup",
  name: "BOE Marine",
  startUrl: "https://www.boemarine.com/web/signup",
  allowedDomains: ["boemarine.com"],
  category: "retail-sports",
  async fill(ctx) {
    const form = "form.oe_signup_form";
    await ctx.cdp.waitFor(`${form} input#confirm_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
