import { clickButton, fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";
import { declineCookies } from "../../adapters/kit/cookieBanner";

/**
 * SeaWorld and Busch Gardens (United Parks) run one site app, each on its own domain with its
 * own account service (/api/sitecore/Account/DoSignUp on that domain), so each brand gets its own
 * adapter; whether one account covers both isn't known, and if it does, the second brand's run
 * stops as "existing-account", which counts as done. The park's "Sign In To Your Personal ...
 * Account" page has a "Create account" tab beside "Sign in": it asks only for an email and a
 * password of at least 6 characters ("You must be 13+ years old to create an account.") and its
 * own "Create account" button creates a free account. The tab and that button read the same, so
 * the run reads only the tab's form.
 */
export function unitedParksSignup(id: string, name: string, domain: string, park: string): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://${domain}/${park}/account/sign-in/`,
    allowedDomains: [domain],
    async fill(ctx) {
      const { cdp } = ctx;
      await declineCookies(cdp);
      // The page opens on its sign-in tab; the create tab's form shows once its tab is picked.
      await clickButton(cdp, /^create account$/i, 30_000);
      await cdp.waitFor("#ca-email", 15_000);
      return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: ".swpe-create-account", maxSteps: 2 });
    },
  };
}
