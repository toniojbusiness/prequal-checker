import { handOffIfBlocked } from "../adapters/guards";
import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";

const START = "https://www.crutchfield.com/secure/account/login.aspx";

/** The create-account form, beside the sign-in one and a footer email sign-up form. */
const FORM = 'form:has([id="createaccountemailinput" i])';

/** Cloudflare's interstitial, by its page title. */
const CHALLENGE = `document.title === "Just a moment..."`;

/**
 * Crutchfield's account menu links "Create" to its login page (/secure/account/login.aspx),
 * whose "CREATE AN ACCOUNT" tab shows the create form: email, a password of at least 8
 * characters and "Re-enter new password", ending in "Submit". No name is asked and there is no
 * terms box or CAPTCHA. The page's footer has an email sign-up form with its own "Submit", kept
 * out by `form`. Every fresh load of the site (9 of 9 while mapping) first shows Cloudflare's
 * "Performing security verification" page, which passes the browser by itself without asking
 * anything but stays up until the page is loaded again, after which the site answers at an
 * address with a session prefix (/S-.../secure/account/login.aspx). The run's start-page check
 * hands that page to the user; if it still shows when they click Continue, the run loads the page
 * once more, as a person would, and a check that shows even then goes back to the user. The
 * cookie banner is answered "Decline".
 */
export default {
  kind: "signup",
  id: "crutchfield-signup",
  name: "Crutchfield",
  startUrl: START,
  allowedDomains: ["crutchfield.com"],
  async fill(ctx) {
    const { cdp } = ctx;
    if (await cdp.evaluate<boolean>(CHALLENGE)) {
      ctx.log("The site's browser check is still showing, loading the page again");
      await cdp.goto(START);
      await handOffIfBlocked(ctx);
    }
    await declineCookies(cdp, { reject: /^decline$/i });
    // The sign-in tab shows first.
    if (!(await cdp.exists(`${FORM} input[name="NewPassword"]`))) await clickButton(cdp, /^create an account$/i, 30_000);
    await cdp.waitFor(`${FORM} input[name="NewPassword"]`, 15_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
