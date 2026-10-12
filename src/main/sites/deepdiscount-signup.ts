import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = 'form:has(input[name="ConfirmUserName"])';

/**
 * DeepDiscount (movies, music and games), its own site: its account page holds the sign-in, order
 * lookup and register forms; the register form (email twice, name, password twice) and its
 * "Register" create the account and open its "Registration Instructions"; DeepDiscount
 * then emails a link, which the run opens from Gmail. Its cookie banner is answered "Reject Optional Cookies", and its
 * email updates box is left unticked.
 */
export default {
  kind: "signup",
  id: "deepdiscount-signup",
  name: "DeepDiscount",
  startUrl: "https://www.deepdiscount.com/account/register",
  allowedDomains: ["deepdiscount.com"],
  emailed: { from: ["deepdiscount.com"], link: "deepdiscount.com" },
  category: "entertainment",
  async fill(ctx) {
    await declineCookies(ctx.cdp, { reject: /^reject optional cookies$/i, timeoutMs: 6000 });
    await ctx.cdp.waitFor(FORM, 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
