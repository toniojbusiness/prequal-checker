import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * BISSELL signs in on its Auth0 Universal Login (auth.bissell.com), at the address the store's
 * account link opens (it carries no per-visit state). The sign-in page's "Sign up" link opens
 * /u/signup, headed "Step 1 of 2": email and a password, whose "Create Account" posts the form
 * to Auth0, whose sign-up page creates the account with it (the page's only submit button).
 * "Continue with" Google, Facebook and Apple are never clicked. Step 2, which follows the click,
 * is unseen. auth.bissell.com runs DataDome, whose check, if it shows, goes to the user.
 */
export default {
  kind: "signup",
  id: "bissell-signup",
  name: "BISSELL",
  startUrl:
    "https://auth.bissell.com/authorize?response_type=code&client_id=cqemzszk9bFaAg2EQqDdpeHhPYoigdjN&redirect_uri=https%3A%2F%2Fwww.bissell.com%2Fon%2Fdemandware.store%2FSites-bissell-Site%2Fdefault%2FLogin-OAuthReentry&scope=openid+profile+email&ui_locales=en-US",
  allowedDomains: ["bissell.com"],
  platform: "sfcc",
  async fill(ctx) {
    const { cdp } = ctx;
    // The link carries the sign-in's state; following it is what a click on it does.
    await cdp.waitFor('a[href*="/u/signup"]', 30_000);
    await cdp.goto(await cdp.evaluate<string>(`document.querySelector('a[href*="/u/signup"]').href`));
    await cdp.waitFor('input[name="email"]', 30_000);
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^create account$/i,
      signUp: true,
      existingAccount: /\bthe user already exists\b/i,
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
