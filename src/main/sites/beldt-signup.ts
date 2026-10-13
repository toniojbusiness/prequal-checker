import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** BELDT Labs (sports supplements), on WooCommerce: its account page's register form takes the email alone; "Register" creates the account and emails a link to set its password, opened from Gmail. */
export default {
  kind: "signup",
  id: "beldt-signup",
  name: "BELDT Labs",
  startUrl: "https://beldt.com/my-account/",
  allowedDomains: ["beldt.com"],
  emailed: { from: ["beldt.com"], link: "beldt.com" },
  category: "retail-food",
  async fill(ctx) {
    const form = 'form:has([name="register"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
