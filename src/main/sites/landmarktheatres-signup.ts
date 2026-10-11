import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";

/**
 * Landmark Theatres' own site (its loyalty program): email twice, names, birth date, ZIP, mobile,
 * preferred cinema, password twice, a newsletter box, unticked, and a terms box; "Create Account"
 * makes it.
 */
export default {
  kind: "signup",
  id: "landmarktheatres-signup",
  name: "Landmark Theatres",
  startUrl: "https://www.landmarktheatres.com/sign-up/",
  allowedDomains: ["landmarktheatres.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input#loyalty-zip-code', 30_000);
    // Its Didomi cookie notice covers the newsletter box until answered.
    await declineCookies(ctx.cdp, { reject: /^(disagree( and close)?|decline|continue without agreeing)$/i });
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form:has(input#loyalty-zip-code)', maxSteps: 2 });
  },
} satisfies SignupAdapter;
