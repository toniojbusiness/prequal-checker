import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Infinite Discs' own site: name, email, phone, a username, password and address, then optional
 * player-profile fields; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "infinitediscs-signup",
  name: "Infinite Discs",
  startUrl: "https://www.infinitediscs.com/signup",
  allowedDomains: ["infinitediscs.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form#reg_form input#entity_password', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: 'form#reg_form', maxSteps: 2 });
  },
} satisfies SignupAdapter;
