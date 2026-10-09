import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";

/**
 * Clarks' register page (the "JOIN US" tab of its login page) is one form: email, first and last
 * name and a password of at least 10 characters, then an optional "One Step to Clarks Rewards"
 * box, an optional "Receive all emails" box and its four interest boxes, all left as they are.
 * "Create account" agrees to the terms by the click itself. The footer's newsletter form has
 * required interest boxes and its own "Join us" button; it is never touched. The cookie banner
 * is answered with "Only Essential".
 */
export default {
  kind: "signup",
  id: "clarks-signup",
  name: "Clarks",
  startUrl: "https://www.clarks.com/en-us/register",
  allowedDomains: ["clarks.com"],
  async fill(ctx) {
    await declineCookies(ctx.cdp, { reject: /^only essential$/i });
    await ctx.cdp.waitFor('input[name="firstName"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form:has(input[name="firstName"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
