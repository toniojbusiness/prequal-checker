import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Rowan (knitting and crochet yarns, patterns and magazines; ships to the US), on Spree:
 * /signup asks the email, first and last name and the password twice; "Create" creates the
 * account.
 */
export default {
  kind: "signup",
  id: "knitrowan-signup",
  name: "Rowan",
  startUrl: "https://knitrowan.com/signup",
  allowedDomains: ["knitrowan.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = "form#new_spree_user";
    await ctx.cdp.waitFor(`${form} #spree_user_password_confirmation`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
