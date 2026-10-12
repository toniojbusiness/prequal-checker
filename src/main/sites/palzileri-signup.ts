import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Pal Zileri's own US site: its sign-in page's "Register" tab shows the register form (first and
 * last name, email, password twice, a privacy box and a newsletter box, unticked); "Register"
 * makes the account.
 */
export default {
  kind: "signup",
  id: "palzileri-signup",
  name: "Pal Zileri",
  startUrl: "https://www.palzileri.com/us/login/",
  allowedDomains: ["palzileri.com"],
  async fill(ctx) {
    // The register form shows on its "Register" tab, beside "Sign In".
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    await clickButton(ctx.cdp, /^register$/i);
    await ctx.cdp.waitFor('input#passwordConfirm', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: 'form:has(input#passwordConfirm)', maxSteps: 2 });
  },
} satisfies SignupAdapter;
