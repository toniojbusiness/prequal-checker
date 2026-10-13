import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = 'form:has(input[name="password2"])';

/**
 * Golfballs.com, its own store: its account page holds the sign-in form and the create form
 * (name, email, password twice), whose "Submit" creates the account and opens My Account; a browser signed in is sent there. Its cookie notice is
 * declined.
 */
export default {
  kind: "signup",
  id: "golfballs-signup",
  name: "Golfballs.com",
  startUrl: "https://www.golfballs.com/account",
  allowedDomains: ["golfballs.com"],
  category: "retail-sports",
  async fill(ctx) {
    await declineCookies(ctx.cdp, { timeoutMs: 5000 });
    await ctx.cdp.waitFor(FORM, 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^(submit|sign up)$/i, signUp: true, form: FORM, signedInAt: /\/myaccount\b/i, maxSteps: 2 });
  },
} satisfies SignupAdapter;
