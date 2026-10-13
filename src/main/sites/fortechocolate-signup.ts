import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Forté Chocolates, on WooCommerce: its account page's register form takes the email alone; "Register" creates the account and emails a link to set its password, opened from Gmail. */
export default {
  kind: "signup",
  id: "fortechocolate-signup",
  name: "Forté Chocolates",
  startUrl: "https://fortechocolate.com/my-account/",
  allowedDomains: ["fortechocolate.com"],
  emailed: { from: ["fortechocolate.com"], link: "fortechocolate.com" },
  category: "retail-food",
  async fill(ctx) {
    await declineCookies(ctx.cdp, { timeoutMs: 4000 });
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
