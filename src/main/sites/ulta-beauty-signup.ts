import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { clickButtonIfShown } from "../adapters/kit/popups";

/**
 * An Ulta Beauty account comes with Ulta Beauty Rewards, which is free. The rewards page sends a
 * visitor who isn't signed in to Ulta's sign-in page (www.ulta.com/u/login), whose "Create
 * account" link opens the whole sign-up form on one page (/u/signup): name, mobile number,
 * email, password, state and an optional birthday month and day. Its button reads "CONTINUE",
 * since a text code to the mobile number follows, but it is the one that creates the account
 * ("By creating an account, you agree to our Terms and Conditions"). The email offers box and
 * the rewards choice are left as they are.
 */
export default {
  kind: "signup",
  id: "ulta-beauty-signup",
  name: "Ulta Beauty",
  startUrl: "https://www.ulta.com/account/rewards",
  allowedDomains: ["ulta.com"],
  async fill(ctx) {
    // The cookie notice ("I Understand" or close) can cover the link; closing it agrees to nothing more.
    await clickButtonIfShown(ctx.cdp, /^close$/i);
    await ctx.cdp.waitFor('a[href*="/u/signup"]', 30_000);
    await ctx.cdp.click('a[href*="/u/signup"]');
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
