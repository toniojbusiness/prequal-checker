import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Architectural Accents (architectural antiques), on WooCommerce: its account page's register form takes the email and a password; "Register" creates the account. */
export default {
  kind: "signup",
  id: "architecturalaccents-signup",
  name: "Architectural Accents",
  startUrl: "https://architecturalaccents.com/my-account/",
  allowedDomains: ["architecturalaccents.com"],
  category: "retail-home",
  async fill(ctx) {
    // WooCommerce's register form, the one whose button is named "register".
    const form = 'form:has([name="register"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
