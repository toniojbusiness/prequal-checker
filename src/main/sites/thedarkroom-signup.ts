import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The Darkroom (film developing by mail), on WooCommerce: its account page holds the login form and, beside it, the register form (username, email and password, and two updates boxes, left unticked); "Register" creates the account. */
export default {
  kind: "signup",
  id: "thedarkroom-signup",
  name: "The Darkroom",
  startUrl: "https://thedarkroom.com/shop/my-account/",
  allowedDomains: ["thedarkroom.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = 'form:has(input[name="email"]):has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
