import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** LLLReptile (reptile animals and supplies), on its own site: email and the password twice; "Register" makes the account. */
export default {
  kind: "signup",
  id: "lllreptile-signup",
  name: "LLLReptile",
  startUrl: "https://www.lllreptile.com/accounts/signup/",
  allowedDomains: ["lllreptile.com"],
  category: "pets",
  async fill(ctx) {
    const form = 'form:has(input[name="password2"])';
    await ctx.cdp.waitFor(`${form} input[name="password2"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
