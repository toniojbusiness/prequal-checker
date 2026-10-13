import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Williams Brewing (home brewing supplies), on its own ASP.NET site. Its log-in page holds the
 * log-in form and, beside it, the register form: a user name (the email) and the password twice,
 * with a "remember me" box left as it is; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "williamsbrewing-signup",
  name: "Williams Brewing",
  startUrl: "https://www.williamsbrewing.com/Login",
  allowedDomains: ["williamsbrewing.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = "form#form1";
    await ctx.cdp.waitFor(`${form} input#ConfirmPassword`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
