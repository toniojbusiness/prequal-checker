import { check, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";

const QUESTIONS: SiteQuestion[] = [
  // "I have read and accepted the privacy policy.", which the site requires.
  { id: "termsAgreement", ask: [/\bread and accepted the privacy policy\b/], controls: ["checkbox"], answer: () => check() },
];

/**
 * Silversea's accounts are My Silversea's (my.silversea.com), whose sign-in page's "Create
 * Account" opens /Account/Register: email, language and a required box accepting the privacy
 * policy, ending in "Create Account", which creates the account (it posts to the site's
 * /Account/RegisterV2). It asks for no password, so the saved one isn't used; how the site lets
 * the user set one afterwards is unseen. No booking is needed. The www.silversea.com "Sign up"
 * is an offers newsletter, not an account. The OneTrust cookie banner is declined.
 */
export default {
  kind: "signup",
  id: "silversea-signup",
  name: "Silversea",
  startUrl: "https://my.silversea.com/Account/Register",
  allowedDomains: ["silversea.com"],
  async fill(ctx) {
    await declineCookies(ctx.cdp, { oneTrust: true });
    await ctx.cdp.waitFor('input[name="Email"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
