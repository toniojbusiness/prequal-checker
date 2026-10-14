import { declineCookies } from "../adapters/kit/cookieBanner";
import { clickLink } from "../adapters/kit/links";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Goya Foods (recipes and favorites account), on WordPress with Ultimate Member. Its log-in page
 * holds, under its "Create Account" tab, the "Join" form: first and last name, email and password;
 * "Join Now" makes the account. Its OneTrust cookie banner is refused first.
 */
export default {
  kind: "signup",
  id: "goya-signup",
  name: "Goya Foods",
  startUrl: "https://www.goya.com/en/login/",
  allowedDomains: ["goya.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = 'form:has(input[name="user_password-15"])';
    await declineCookies(ctx.cdp, { oneTrust: true });
    await clickLink(ctx.cdp, /^create account$/i, 30_000);
    await ctx.cdp.waitFor(`${form} input[name="user_password-15"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^join now$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
