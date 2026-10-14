import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Yukon Charlie's (snowshoes and trekking poles), on WooCommerce: its account page's register form takes the email and a password, with a newsletter box left unticked; "Register" creates the account. Its cookie banner is declined. */
export default {
  kind: "signup",
  id: "yukoncharlies-signup",
  name: "Yukon Charlie's",
  startUrl: "https://yukoncharlies.com/my-account/",
  allowedDomains: ["yukoncharlies.com"],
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
