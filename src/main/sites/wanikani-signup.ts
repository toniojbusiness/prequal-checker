import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * WaniKani (Tofugu's Japanese kanji course; its first levels are free), on Rails. Its sign-up page
 * is one form: a username (the profile's), first name, the email twice, password, and the Terms of
 * Service and Privacy Policy boxes (ticked); "Sign up" makes the free account.
 */
export default {
  kind: "signup",
  id: "wanikani-signup",
  name: "WaniKani",
  startUrl: "https://www.wanikani.com/signup",
  allowedDomains: ["wanikani.com"],
  category: "education",
  async fill(ctx) {
    const form = 'form.wk-form[action="/account"]';
    await ctx.cdp.waitFor(`${form} input#user_confirm_email`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
