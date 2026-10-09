import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";

/**
 * Rockler's "Create New Customer Account" page (Magento, /customer/account/create/) is one form:
 * first and last name, email, "Sign up to receive exclusive offers + promotions" (it comes
 * ticked and is left as it is), and a password twice. "CREATE AN ACCOUNT" creates the account.
 * The form carries an invisible reCAPTCHA, which the site can turn into a challenge after the
 * click. The scan is kept to the form (#form-validate), away from the footer's newsletter box.
 * The Cookiebot banner offers only "MANAGE PREFERENCES" and "ACCEPT"; its preferences have
 * "DECLINE ALL".
 */
export default {
  kind: "signup",
  id: "rockler-signup",
  name: "Rockler",
  startUrl: "https://www.rockler.com/customer/account/create/",
  allowedDomains: ["rockler.com"],
  async fill(ctx) {
    const form = "#form-validate";
    await ctx.cdp.waitFor(form, 30_000);
    await declineCookies(ctx.cdp, { settings: /^manage preferences$/i, confirm: /^decline all$/i });
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
