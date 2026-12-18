import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * CoolStuffInc.com, on its own storefront, rebuilt by December 2026 (user_login.php and its tabs
 * are gone). Its register page, "Create account", is one form: email and the password twice
 * ("Passwords can be between 12 and 72 characters."); "Create account" creates the account. The
 * log-in form in the page's account menu is never filled.
 */
export default {
  kind: "signup",
  id: "coolstuffinc-signup",
  name: "CoolStuffInc.com",
  startUrl: "https://www.coolstuffinc.com/account/register",
  allowedDomains: ["coolstuffinc.com"],
  async fill(ctx) {
    const form = 'form[action="/account/register"]';
    await ctx.cdp.waitFor(`${form} input#confirm-password`, 30_000);
    const run = withPasswordRule(ctx, (pw) => pw.length >= 12 && pw.length <= 72, "CoolStuffInc.com takes only passwords of 12 to 72 characters");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
