import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Frame It Easy (custom picture frames), on its own site. Its log-in page holds the log-in form and,
 * beside it, the create form: email and the password twice; "Create Account" makes the account.
 * The page's reCAPTCHA Enterprise is invisible.
 */
export default {
  kind: "signup",
  id: "frameiteasy-signup",
  name: "Frame It Easy",
  startUrl: "https://www.frameiteasy.com/login",
  allowedDomains: ["frameiteasy.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = 'form[name="create_account"]';
    await ctx.cdp.waitFor(`${form} input[name="new_password_2"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
