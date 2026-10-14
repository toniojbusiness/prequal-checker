import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * 7digital (DRM-free music download store), its US storefront on its own site: /signup asks the
 * email and a password, with the required "I agree to the 7digital terms and conditions" box,
 * ticked; "Sign Me Up" creates the account.
 */
export default {
  kind: "signup",
  id: "7digital-signup",
  name: "7digital",
  startUrl: "https://us.7digital.com/signup",
  allowedDomains: ["7digital.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = 'form[action="/signup"]';
    await ctx.cdp.waitFor(`${form} input[name="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign me up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
