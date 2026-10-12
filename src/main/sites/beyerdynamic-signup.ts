import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";

/**
 * beyerdynamic's own North America store: its sign-in page's "CREATE ACCOUNT" tab shows the
 * create form, drawn by script: email, a password twice, an optional prefix, first and last
 * name. The form's own "Create Account" makes the account. Its Usercentrics privacy dialog
 * covers the page until answered: "Reject" keeps the optional cookies off.
 */
export default {
  kind: "signup",
  id: "beyerdynamic-signup",
  name: "beyerdynamic",
  startUrl: "https://north-america.beyerdynamic.com/account/signin",
  allowedDomains: ["beyerdynamic.com"],
  async fill(ctx) {
    await declineCookies(ctx.cdp, { reject: /^reject$/i, timeoutMs: 15_000 });
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    await clickButton(ctx.cdp, /^create account$/i);
    await ctx.cdp.waitFor('input[name="confirmPassword"]', 15_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
