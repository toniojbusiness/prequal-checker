import { declineCookies } from "../adapters/kit/cookieBanner";
import { clickButtonIfShown } from "../adapters/kit/popups";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The Knot's free wedding-planning account: the home page's "Log in" opens its log-in dialog,
 * whose "Join now" shows the sign-up dialog with email and password (upper and lower case and a
 * number). "Sign up" makes the account.
 */
export default {
  kind: "signup",
  id: "theknot-signup",
  name: "The Knot",
  startUrl: "https://www.theknot.com/",
  allowedDomains: ["theknot.com", "xogrp.com"],
  category: "services",
  async fill(ctx) {
    await declineCookies(ctx.cdp);
    if (!(await clickButtonIfShown(ctx.cdp, /^log in$/i, 20_000))) await clickButtonIfShown(ctx.cdp, /^sign up$/i, 5_000);
    await clickButtonIfShown(ctx.cdp, /^join now$/i, 10_000);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form:has(input[type="password"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
