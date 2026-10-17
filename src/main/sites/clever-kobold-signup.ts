import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The Clever Kobold (a game store and event space, Groton, Connecticut), on ShadowPOS: its
 * register page's password form asks the full name, the email and a password of 8 or more
 * characters; "Create account with Email" creates the account and opens /account. The magic-link
 * form below it is left alone.
 */
export default {
  kind: "signup",
  id: "clever-kobold-signup",
  name: "The Clever Kobold",
  startUrl: "https://thecleverkobold.com/auth/register",
  allowedDomains: ["thecleverkobold.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = "form#password-register-form";
    await ctx.cdp.waitFor(`${form} input#register-password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account with email$/i, signUp: true, form, signedInAt: /\/account\b/i, maxSteps: 2 });
  },
} satisfies SignupAdapter;
