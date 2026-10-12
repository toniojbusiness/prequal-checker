import { clickLink } from "../adapters/kit/links";
import { clickButtonIfShown } from "../adapters/kit/popups";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * BuzzFeed, on its own sign-in (auth.buzzfeed.com): the header's "Sign In" opens "Confirm it's
 * you", whose "Sign up" opens "Create Your Account". The email comes first (Continue), then the
 * password, whose Continue creates the free account.
 */
export default {
  kind: "signup",
  id: "buzzfeed-signup",
  name: "BuzzFeed",
  startUrl: "https://www.buzzfeed.com/",
  allowedDomains: ["buzzfeed.com"],
  category: "entertainment",
  async fill(ctx) {
    if (!(await clickButtonIfShown(ctx.cdp, /^sign in$/i, 15_000))) await clickLink(ctx.cdp, /^sign in$/i);
    if (!(await clickButtonIfShown(ctx.cdp, /^sign up$/i, 15_000))) await clickLink(ctx.cdp, /^sign up$/i);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /^continue$/i, nextOnlyAt: /\/u\/signup\/identifier/, submit: /^continue$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
