import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** ULA Equipment (ultralight backpacks), on WooCommerce: its account page's register form takes the email and a password, with a newsletter box left unticked; "Register" creates the account. */
export default {
  kind: "signup",
  id: "ulaequipment-signup",
  name: "ULA Equipment",
  startUrl: "https://www.ula-equipment.com/my-account/",
  allowedDomains: ["ula-equipment.com"],
  category: "retail-sports",
  async fill(ctx) {
    const form = 'form:has([name="register"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
