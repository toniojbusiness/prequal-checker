import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Safford Equipment Company (outdoor power equipment), on WooCommerce: its register page asks a username (the profile's), the email and the password twice, labelled only by placeholders; "Create Account" creates the account. */
export default {
  kind: "signup",
  id: "saffordequipment-signup",
  name: "Safford Equipment Company",
  startUrl: "https://saffordequipment.com/register/",
  allowedDomains: ["saffordequipment.com"],
  category: "retail-tools",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
