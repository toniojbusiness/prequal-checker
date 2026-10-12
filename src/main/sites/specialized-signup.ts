import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Specialized's own US site: its sign-in page's "Create Account" button shows the create form,
 * drawn by script, with a password twice; its "Create Account" makes the account.
 */
export default {
  kind: "signup",
  id: "specialized-signup",
  name: "Specialized",
  startUrl: "https://www.specialized.com/us/en/account/login",
  allowedDomains: ["specialized.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    await clickButton(ctx.cdp, /^create account$/i);
    await ctx.cdp.waitUntil(`[...document.querySelectorAll('input[type="password"]')].filter((e) => e.offsetParent).length >= 2`, 30_000, "the create form");
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
