import { handOffIfBlocked } from "../adapters/guards";
import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Harbor Freight's registration page (the sign-in page's "Get Started") asks for first and last
 * name, the email, a password (8 to 128 characters) and its confirmation, an optional phone
 * number and a "Keep me signed in" box, left as it is. No box on the form depends on the phone,
 * and none agrees to terms or signs up for offers. "Create Account" creates the account. The
 * search box in the header is a form of its own, so only the registration form is filled. Its
 * cookie banner is answered with "Reject All Cookies". HUMAN's "Press & Hold" bot check guards
 * the site: it covered the home page on one load in four while mapping, and it refuses plain
 * fetches of every page outright; when it shows, the run hands it to the user.
 */
export default {
  kind: "signup",
  id: "harborfreight-signup",
  name: "Harbor Freight",
  startUrl: "https://www.harborfreight.com/my-account/register",
  allowedDomains: ["harborfreight.com"],
  async fill(ctx) {
    const { cdp } = ctx;
    const form = "form:has(#register-email)";
    try {
      await cdp.waitFor(form, 15_000);
    } catch {
      await handOffIfBlocked(ctx);
      await cdp.waitFor(form, 15_000);
    }
    await declineCookies(cdp);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
