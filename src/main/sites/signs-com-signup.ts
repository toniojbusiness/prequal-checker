import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Signs.com (custom signs), its own store: its login page's "Create Account" shows "Create a
 * Signs.com Account" (name, email, password twice); its own "CREATE ACCOUNT" creates the account.
 * Its email-updates box is left unticked.
 */
export default {
  kind: "signup",
  id: "signs-com-signup",
  name: "Signs.com",
  startUrl: "https://checkout.signs.com/customer/login",
  allowedDomains: ["signs.com"],
  category: "retail-print",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="password"]', 30_000);
    await clickButton(ctx.cdp, /^create account$/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form:has(input[type="password"] ~ input[type="password"]), form:has(input[name*="confirm" i])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
