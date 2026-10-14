import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Musicnotes (sheet music), on its own site: the sign-in page's "Create your free account!" form
 * asks first and last name, the email and the password twice, with "Send me special sales and
 * offers via email!" left unticked. "Create Account" creates the account.
 */
export default {
  kind: "signup",
  id: "musicnotes-signup",
  name: "Musicnotes",
  startUrl: "https://my.musicnotes.com/account/sign-in?si=in&rc=1",
  allowedDomains: ["musicnotes.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = "form.sign-up-form";
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
