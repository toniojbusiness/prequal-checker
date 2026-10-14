import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Terrapass (carbon offsets), on WooCommerce: its account page's register form takes the email and a password (its anti-spam box is left empty); "Register" creates the account (not the footer's "Subscribe"). */
export default {
  kind: "signup",
  id: "terrapass-signup",
  name: "Terrapass",
  startUrl: "https://terrapass.com/my-account/",
  allowedDomains: ["terrapass.com"],
  category: "retail-general",
  async fill(ctx) {
    await declineCookies(ctx.cdp, { timeoutMs: 4000 });
    // WooCommerce's register form, the one whose button is named "register".
    const form = 'form:has([name="register"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
