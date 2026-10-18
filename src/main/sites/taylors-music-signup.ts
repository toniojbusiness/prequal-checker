import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Taylor's Music (a music store and studios, West Chester, Pennsylvania, since 1968), on
 * WordPress with its own register page: a username (the profile's), the email and the password
 * twice; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "taylors-music-signup",
  name: "Taylor's Music",
  startUrl: "https://shop.taylorsmusic.com/register/",
  allowedDomains: ["taylorsmusic.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = "form#registerform";
    await ctx.cdp.waitFor(`${form} input#pass2`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
