import { declineCookies } from "../../adapters/kit/cookieBanner";
import { fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/**
 * Chico's, White House Black Market and Soma (Chico's FAS) share one storefront and one Auth0
 * Universal Login setup but not accounts: each brand signs in on its own login.<brand>.com.
 * The store's /store/account/ redirects there, and the sign-in page's "Create One" link opens
 * /u/signup: one page with the email and a password, whose "NEXT" posts the form to Auth0 and
 * creates the account (the page's only submit button). The page says "By creating an account
 * you are agreeing to our Site Terms of use & Privacy Policy": there is no terms box, and no
 * marketing email box. Whatever the brand asks after the account exists is left unseen here.
 * The OneTrust cookie banner ("REJECT TARGETING") is declined.
 */
export function chicosFasSignup(id: string, name: string, domain: string): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://www.${domain}/store/account/`,
    allowedDomains: [domain],
    async fill(ctx) {
      const { cdp } = ctx;
      // The link carries the sign-in's state; following it is what a click on it does.
      await cdp.waitFor('a[href*="/u/signup"]', 30_000);
      await cdp.goto(await cdp.evaluate<string>(`document.querySelector('a[href*="/u/signup"]').href`));
      await cdp.waitFor('input[name="email"]', 30_000);
      await declineCookies(cdp, { oneTrust: true, timeoutMs: 5000 });
      return fillSteps(ctx, { next: /(?!)/, submit: /^next$/i, signUp: true, maxSteps: 2 });
    },
  };
}
