import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * LLLReptile (reptile animals and supplies), on its own site: email and the password twice;
 * "Register" makes the account, signs the browser in and opens the home page. A browser already
 * signed in is sent from the sign-up page to the home page too: an account made before this run.
 */
export default {
  kind: "signup",
  id: "lllreptile-signup",
  name: "LLLReptile",
  startUrl: "https://www.lllreptile.com/accounts/signup/",
  allowedDomains: ["lllreptile.com"],
  category: "pets",
  async fill(ctx) {
    const form = 'form:has(input[name="password2"])';
    await ctx.cdp.waitUntil(`location.pathname === "/" || !!document.querySelector(${JSON.stringify(`${form} input[name="password2"]`)})`, 30_000, "the sign-up form");
    if (await ctx.cdp.evaluate<boolean>('location.pathname === "/"')) {
      ctx.log("LLLReptile already has this browser signed in to an account");
      return "existing-account";
    }
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
