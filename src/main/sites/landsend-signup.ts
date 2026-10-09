import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Lands' End's create-account page (the sign-in page's "CREATE AN ACCOUNT") asks for a first
 * name, the email and a password (at least 8 characters, with a letter and a number), and has
 * an "I am a resident of the EU" box, left as it is. "CREATE ACCOUNT" creates the account; no
 * box agrees to terms. The footer's email and text sign-ups are forms of their own, so only
 * the account form is filled. The cookie bar along the bottom offers only "ACCEPT COOKIES" and
 * "Close", and covers nothing, so it is left.
 */
export default {
  kind: "signup",
  id: "landsend-signup",
  name: "Lands' End",
  startUrl: "https://www.landsend.com/co/account/register",
  allowedDomains: ["landsend.com"],
  async fill(ctx) {
    const form = 'form:has(input[name="firstName"])';
    // The page is drawn by its scripts a while after it loads.
    await ctx.cdp.waitFor(`${form} input[name="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
