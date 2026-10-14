import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The Fluxion (chest binders and gender-neutral clothing), on WooCommerce: its account page's register form takes the email and a password, with a newsletter box left unticked; "Register" creates the account (not the footer's "Subscribe"). */
export default {
  kind: "signup",
  id: "thefluxion-signup",
  name: "The Fluxion",
  startUrl: "https://thefluxion.com/my-account/",
  allowedDomains: ["thefluxion.com"],
  category: "retail-apparel",
  async fill(ctx) {
    // WooCommerce's register form, the one whose button is named "register".
    const form = 'form:has([name="register"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
