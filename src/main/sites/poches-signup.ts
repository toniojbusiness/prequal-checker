import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Poche's (Cajun meats and foods, Breaux Bridge), on WooCommerce: its account page's register form takes a username, the email and a password; "Register" creates the account. Its cookie dialog is declined. */
export default {
  kind: "signup",
  id: "poches-signup",
  name: "Poche's",
  startUrl: "https://poches.com/my-account/",
  allowedDomains: ["poches.com"],
  category: "retail-food",
  async fill(ctx) {
    await declineCookies(ctx.cdp, { timeoutMs: 5000 });
    // WooCommerce's register form, the one whose button is named "register".
    const form = 'form:has([name="register"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
