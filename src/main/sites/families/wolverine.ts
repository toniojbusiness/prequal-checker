import { declineCookies } from "../../adapters/kit/cookieBanner";
import { fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/**
 * Merrell and Saucony (Wolverine World Wide) share one storefront but not accounts: each brand
 * has its own ("your Merrell.com account"). The account page shows the sign-in form beside a
 * "Create an Account Now" button, which posts a form of its own to open the registration page
 * at the same address. That page is one form: first and last name, ZIP code, the email and the
 * password twice each, a required terms box, an optional mailing address, left as it is (its
 * first line is an address lookup), Saucony's optional gender, also left, and an email
 * marketing box the site ticks itself, which is unticked. Its "Complete Registration" creates
 * the account. The footer's newsletter box has a button of its own, never clicked. The
 * OneTrust cookie banner ("Essential Cookies Only") is declined.
 */
export function wolverineSignup(id: string, name: string, domain: string, accountPath: string): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://www.${domain}${accountPath}`,
    allowedDomains: [domain],
    async fill(ctx) {
      const { cdp } = ctx;
      await cdp.waitFor("#account-register-btn", 30_000);
      await declineCookies(cdp, { oneTrust: true });
      // Clicked before filling: the sign-in form beside it would take the saved password.
      await cdp.click("#account-register-btn");
      const form = "form#RegistrationForm";
      await cdp.waitFor(form, 30_000);
      // One page, so there is never a button to advance with.
      return fillSteps(ctx, { next: /(?!)/, submit: /^complete registration$/i, signUp: true, form, maxSteps: 2 });
    },
  };
}
