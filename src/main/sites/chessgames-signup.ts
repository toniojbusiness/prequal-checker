import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Chessgames.com (chess game database and community), on its own Node site. Its register page is
 * one form: a username (the profile's), the password twice and email; "Create Profile" makes the
 * free account. Premium membership is optional and paid.
 */
export default {
  kind: "signup",
  id: "chessgames-signup",
  name: "Chessgames.com",
  startUrl: "https://www.chessgames.com/nodejs/user/signup",
  allowedDomains: ["chessgames.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = 'form[action="/nodejs/user/signup"]';
    await ctx.cdp.waitFor(`${form} input#input-password-confirm`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create profile$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
