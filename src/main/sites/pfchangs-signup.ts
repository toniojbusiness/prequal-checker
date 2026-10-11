import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { clickIfShown } from "../adapters/kit/popups";

/**
 * P.F. Chang's own site: its Rewards sign-up form, drawn by script, with a password twice; "Submit"
 * makes the account.
 */
export default {
  kind: "signup",
  id: "pfchangs-signup",
  name: "P.F. Chang's",
  startUrl: "https://www.pfchangs.com/account/sign-up",
  allowedDomains: ["pfchangs.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    // Its cookie banner covers the form until answered: "Decline All".
    await clickIfShown(ctx.cdp, "#declineAllCookieButton", 8000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
