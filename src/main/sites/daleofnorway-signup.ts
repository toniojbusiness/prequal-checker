import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Dale of Norway (wool sweaters), on its own US store: its new-account page asks the name, email and password twice, with a required privacy box (ticked) and a newsletter box (left unticked); "Register" creates the account (not the footer's newsletter "Sign Me Up"). */
export default {
  kind: "signup",
  id: "daleofnorway-signup",
  name: "Dale of Norway",
  startUrl: "https://us.daleofnorway.com/new-customer-account/",
  allowedDomains: ["daleofnorway.com"],
  category: "retail-apparel",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
