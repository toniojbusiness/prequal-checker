import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Chelsea Green Publishing (books, Vermont), on WooCommerce: its account page's register form takes the email and a password; "Register" creates the account (not the newsletter's "Sign Up"). */
export default {
  kind: "signup",
  id: "chelseagreen-signup",
  name: "Chelsea Green Publishing",
  startUrl: "https://www.chelseagreen.com/my-account/",
  allowedDomains: ["chelseagreen.com"],
  category: "retail-print",
  async fill(ctx) {
    // WooCommerce's register form, the one whose button is named "register".
    const form = 'form:has([name="register"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
