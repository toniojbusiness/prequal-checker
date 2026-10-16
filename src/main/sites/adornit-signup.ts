import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Adornit (a women's clothing and home decor brand, Utah), on Spree: its sign-up form asks the
 * email and the password twice, beside a subscribe box (unticked); "Create" creates the account.
 * The footer's newsletter form is never filled.
 */
export default {
  kind: "signup",
  id: "adornit-signup",
  name: "Adornit",
  startUrl: "https://adornit.com/signup",
  allowedDomains: ["adornit.com"],
  category: "retail-apparel",
  async fill(ctx) {
    const form = 'form:has(input[name="spree_user[password_confirmation]"])';
    await ctx.cdp.waitFor(`${form} input[name="spree_user[password_confirmation]"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
