import { clickLink } from "../adapters/kit/links";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * HuffPost's free reader account, on its own Auth0 sign-in (auth.huffpost.com, separate from
 * BuzzFeed's): the home page's "Log In" opens the sign-in page, whose "Sign up" link shows first
 * and last name, email and password. "Continue" makes the account (a welcome email follows) and
 * opens a follow-up prompt of its own (/u/custom-prompt), which ends the run as sent.
 */
export default {
  kind: "signup",
  id: "huffpost-signup",
  name: "HuffPost",
  startUrl: "https://www.huffpost.com/",
  allowedDomains: ["huffpost.com"],
  category: "entertainment",
  async fill(ctx) {
    await clickLink(ctx.cdp, /^log in$/i, 20_000);
    await waitForBox(ctx, /e-?mail|username/i);
    await clickLink(ctx.cdp, /^sign up$/i);
    await ctx.cdp.waitFor('form input[type="password"]', 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, signedInAt: /^https:\/\/auth\.huffpost\.com\/u\/custom-prompt\//, maxSteps: 2 });
  },
} satisfies SignupAdapter;
