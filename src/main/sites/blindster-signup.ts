import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = 'form:has(input[name="_repeatPassword"])';

/** Blindster (window blinds), its own store: its register page, "New Customer Account" (name, email, phone, password twice); "Register" creates the account. A consent banner is declined. */
export default {
  kind: "signup",
  id: "blindster-signup",
  name: "Blindster",
  startUrl: "https://www.blindster.com/register",
  allowedDomains: ["blindster.com"],
  category: "retail-home",
  async fill(ctx) {
    await declineCookies(ctx.cdp, { timeoutMs: 5000 });
    await ctx.cdp.waitFor(FORM, 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
