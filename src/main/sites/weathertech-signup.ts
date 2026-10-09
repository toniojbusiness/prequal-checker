import { declineCookies } from "../adapters/kit/cookieBanner";
import { clickLink } from "../adapters/kit/links";
import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The registration form, apart from the sign-in, order-status and footer email-list forms. */
const FORM = 'form:has([name="dwfrm_profile_customer_firstname"])';

/** The password box's pattern, with the 8 to 20 characters its message gives. */
const PASSWORD_RULE = /^(?=.*\d)(?=.*[a-z])(?=.*[A-Z])(?=.*\W)(?!.* ).{8,20}$/;

/**
 * WeatherTech's account page (/login/, Salesforce Commerce Cloud) shows "SIGN IN" and, behind its
 * "CREATE ACCOUNT" tab, "Account Details": first and last name, the email and its confirmation,
 * a password and its confirmation, then "Join the List" with "Yes, I would like to receive
 * updates and special promotions via email", which the page ticks and which is left so: the
 * account receives WeatherTech's promotional emails unless the user unticks it. "Register"
 * creates the account; there is no terms box. The form carries an invisible reCAPTCHA, which
 * asks nothing unless it challenges the click, then goes to the user. The cookie banner is
 * answered with "Deny Non-Essential". Cloudflare's check showed on all 3 loads of the page while
 * mapping and passed each time on the one fresh load the run gives it; it didn't show on the
 * home page (1 load).
 */
export default {
  kind: "signup",
  id: "weathertech-signup",
  name: "WeatherTech",
  startUrl: "https://www.weathertech.com/login/",
  allowedDomains: ["weathertech.com"],
  async fill(ctx) {
    const { cdp } = ctx;
    await declineCookies(cdp);
    await clickLink(cdp, /^create account$/i, 30_000);
    await cdp.waitFor(`${FORM} [name="dwfrm_profile_login_passwordconfirm"]`, 30_000);
    // Another saved password would be refused, so the user picks one for this site.
    const run = withPasswordRule(ctx, PASSWORD_RULE, "WeatherTech takes only passwords of 8 to 20 characters with a lowercase letter, a capital, a number and a special character, and no spaces");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^register$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
