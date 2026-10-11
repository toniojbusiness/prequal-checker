import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The Shade Store's own site: its sign-up form beside the sign-in form (first and last name, email,
 * password twice, an optional how-did-you-hear list); "Register" makes the account and agrees to
 * the terms by the click itself.
 */
export default {
  kind: "signup",
  id: "theshadestore-signup",
  name: "The Shade Store",
  startUrl: "https://www.theshadestore.com/my-account",
  allowedDomains: ["theshadestore.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form[name="account-signup"] input#password-confirm', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: 'form[name="account-signup"]', maxSteps: 2 });
  },
} satisfies SignupAdapter;
