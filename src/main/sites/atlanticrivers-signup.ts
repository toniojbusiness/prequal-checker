import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Atlantic Rivers Outfitting (fly fishing), on WooCommerce: its account page's register form takes the name and email, with a newsletter box left unticked; "Register" creates the account and emails a link to set its password, opened from Gmail. */
export default {
  kind: "signup",
  id: "atlanticrivers-signup",
  name: "Atlantic Rivers Outfitting",
  startUrl: "https://www.atlanticrivers.com/my-account/",
  allowedDomains: ["atlanticrivers.com"],
  emailed: { from: ["atlanticrivers.com"], link: "atlanticrivers.com" },
  category: "retail-sports",
  async fill(ctx) {
    // WooCommerce's register form, the one whose button is named "register".
    const form = 'form:has([name="register"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
