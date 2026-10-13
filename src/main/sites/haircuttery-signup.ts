import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = 'form:has(input[name="mobilePhone"])';

/**
 * Hair Cuttery Perks, its own site: one sign-up form (name, email, mobile phone, password; the
 * referral code left empty); "REGISTER" creates the account. Its cookie banner is answered "Reject
 * All".
 */
export default {
  kind: "signup",
  id: "haircuttery-signup",
  name: "Hair Cuttery",
  startUrl: "https://www.haircuttery.com/register/",
  allowedDomains: ["haircuttery.com"],
  category: "services",
  async fill(ctx) {
    await declineCookies(ctx.cdp, { reject: /^reject all$/i, timeoutMs: 6000 });
    await ctx.cdp.waitFor(FORM, 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
