import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * SmallsLIVE (the Smalls and Mezzrow jazz clubs' live streams and archive), on its own Django site.
 * Its free sign-up page is one form: email, the password twice, first and last name, a terms box
 * (ticked) and a news box (left unticked); "Sign up with email" makes the free account, which
 * waits on its "Verify your e-mail address" page for the link it emails, from a sender not yet
 * known. The page's pop-up copy of the form, behind its "Become a member" buttons, is left alone.
 */
export default {
  kind: "signup",
  id: "smallslive-signup",
  name: "SmallsLIVE",
  startUrl: "https://www.smallslive.com/accounts/signup/free/",
  allowedDomains: ["smallslive.com"],
  category: "entertainment",
  asks: ["emailed-link"],
  async fill(ctx) {
    const form = 'form[action="/accounts/signup/free/"]';
    await ctx.cdp.waitFor(`${form} input#id_password2`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up with email$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
