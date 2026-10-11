import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Abe's of Maine, on its own storefront. Its account page is one form holding the sign-in, the
 * forgotten-password box and the "New Customers" column: email, first and last name and the
 * password twice. The run keeps to that column, whose "Register" creates the account.
 */
export default {
  kind: "signup",
  id: "abesofmaine-signup",
  name: "Abe's of Maine",
  startUrl: "https://www.abesofmaine.com/Account/",
  allowedDomains: ["abesofmaine.com"],
  async fill(ctx) {
    const form = "div.col-sm-6:has(#CreateEmail)";
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
