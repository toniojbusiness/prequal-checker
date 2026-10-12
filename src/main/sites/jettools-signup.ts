import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * JET Tools' own site (JPW Industries): its create-account page asks first and last name, email
 * and a password; the news box is left unticked. "CREATE AN ACCOUNT" makes the account. The
 * footer's sign-up form has its own boxes and "SIGN UP", never clicked. Its cookie banner is
 * answered "Opt-out".
 */
export default {
  kind: "signup",
  id: "jettools-signup",
  name: "JET Tools",
  startUrl: "https://www.jettools.com/create-account",
  allowedDomains: ["jettools.com"],
  async fill(ctx) {
    const form = 'form:has(input[name="customer.firstname"])';
    await ctx.cdp.waitFor(form, 30_000);
    await declineCookies(ctx.cdp, { reject: /^opt-out$/i });
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
