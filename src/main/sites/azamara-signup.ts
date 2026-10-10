import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { clickLink } from "../adapters/kit/links";
import { withPasswordRule } from "../adapters/kit/password";
import { clickIfShown } from "../adapters/kit/popups";
import { declineCookies } from "../adapters/kit/cookieBanner";

/** The site's password rule: at least 8 characters, with a lowercase letter, a capital and a number. */
const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;

/**
 * Azamara signs in with an Okta sign-in widget on its /login page (its identity service is
 * id.azamara.com). The widget's "Sign up" link swaps in its sign-up form: first and last name,
 * email, country of residence (a searchable list), a marketing emails box left as it is, and a
 * password, ending in "Sign Up", which creates the account; Okta then asks to verify the email,
 * which goes to the user. The password must not contain parts of the email either, which only
 * the site can check. The page's "Sign Up to Receive Special Offers" pop-up opens over the
 * widget and is closed, and the scan is kept to the widget, away from the footer's newsletter
 * box.
 */
export default {
  kind: "signup",
  id: "azamara-signup",
  name: "Azamara",
  startUrl: "https://www.azamara.com/login",
  allowedDomains: ["azamara.com"],
  async fill(ctx) {
    const { cdp } = ctx;
    // A first visit gets OneTrust's cookie banner over the widget's "Sign up" link.
    await declineCookies(cdp, { oneTrust: true });
    await clickIfShown(cdp, "#welcome-gate .btn-close", 8000);
    await clickLink(cdp, /^sign up$/i);
    await cdp.waitFor('input[name="userProfile.firstName"]', 15_000);
    // Another saved password would be refused, so the user picks one for this site.
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Azamara takes only passwords of at least 8 characters with a lowercase letter, a capital and a number");
    // One form, so there is never a button to advance with.
    return fillSteps(run, {
      next: /(?!)/,
      submit: /^sign up$/i,
      signUp: true,
      form: "#okta-sign-in",
      maxSteps: 2,
      // The offers pop-up can open again a while after the page loads.
      beforePage: async ({ cdp }) => {
        await clickIfShown(cdp, "#welcome-gate .btn-close", 500);
      },
    });
  },
} satisfies SignupAdapter;
