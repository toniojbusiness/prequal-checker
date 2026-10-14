import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * OER Commons (ISKME's open educational resources library), on Django. Its sign-up page is one
 * form: a username (the profile's), an optional email (filled) and the password twice; "Sign Up"
 * makes the free account.
 */
export default {
  kind: "signup",
  id: "oercommons-signup",
  name: "OER Commons",
  startUrl: "https://oercommons.org/accounts/signup/",
  allowedDomains: ["oercommons.org"],
  category: "education",
  async fill(ctx) {
    const form = 'form[action="/accounts/signup/"]';
    await ctx.cdp.waitFor(`${form} input#id_password2`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
