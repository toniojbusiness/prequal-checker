import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = 'form:has(input[name="first_name"])';

/** Ties.com, its own store: its sign-up page (name, email, password); "CREATE ACCOUNT" creates the account. Its cookie notice is declined. */
export default {
  kind: "signup",
  id: "ties-signup",
  name: "Ties.com",
  startUrl: "https://www.ties.com/account-signup",
  allowedDomains: ["ties.com"],
  category: "retail-apparel",
  async fill(ctx) {
    await declineCookies(ctx.cdp, { reject: /^decline$/i, timeoutMs: 6000 });
    await ctx.cdp.waitFor(FORM, 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
