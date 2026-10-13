import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** MochiThings (stationery and organizers), on its own store: its sign-up page asks the email and the password twice (its hidden "if you are a human, ignore" box is left empty); "Register" creates the account. */
export default {
  kind: "signup",
  id: "mochithings-signup",
  name: "MochiThings",
  startUrl: "https://shop.mochithings.com/customers/sign_up",
  allowedDomains: ["mochithings.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
