import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Lady M (cakes and pastries), on its own site: its sign-up page asks the name, email, phone, birthday and the password twice, with a required terms box, ticked; "Create Account" creates the account. Its cookie banner is answered "Reject All". */
export default {
  kind: "signup",
  id: "ladym-signup",
  name: "Lady M",
  startUrl: "https://www.ladym.com/signup",
  allowedDomains: ["ladym.com"],
  category: "retail-food",
  async fill(ctx) {
    await declineCookies(ctx.cdp, { reject: /^reject all$/i });
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
