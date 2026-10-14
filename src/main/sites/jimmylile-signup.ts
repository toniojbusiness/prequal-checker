import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Lile Knives (hand-made knives, Arkansas), on WooCommerce: its account page's register form takes the email and a password, with a promotional-offers box left unticked; "Register" creates the account. */
export default {
  kind: "signup",
  id: "jimmylile-signup",
  name: "Lile Knives",
  startUrl: "https://jimmylile.com/my-account/",
  allowedDomains: ["jimmylile.com"],
  category: "retail-sports",
  async fill(ctx) {
    await declineCookies(ctx.cdp, { timeoutMs: 4000 });
    // WooCommerce's register form, the one whose button is named "register".
    const form = 'form:has([name="register"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
