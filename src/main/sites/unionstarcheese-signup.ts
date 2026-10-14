import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Union Star Cheese (cheese factory store, Fremont, Wisconsin), on its own ASP.NET site. Its log-in
 * page shows the sign-in form; its "Sign Up" link shows the sign-up form instead: the email twice,
 * a user name (the profile's username) and the password twice; "Create Account" makes the account.
 */
export default {
  kind: "signup",
  id: "unionstarcheese-signup",
  name: "Union Star Cheese",
  startUrl: "https://www.unionstarcheese.com/User/Login",
  allowedDomains: ["unionstarcheese.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = "form#CreateAccountForm";
    await ctx.cdp.click("a.js-userLoginPopupCreateTab", 30_000);
    await ctx.cdp.waitFor(`${form} input#Password2`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
