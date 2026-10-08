import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";

/**
 * Victoria's Secret (with PINK, one account) signs in and creates accounts from one email-first
 * page: after Continue, a new email gets the create-account form (name, password, phone) and a
 * known one "Choose Sign-in Method". The form's button reads "Continue" too, but it is the one
 * that creates the account: the site's code sends the form as its create-account request, and
 * may answer with a verification code to enter, which goes to the user. A modal cookie banner
 * covers the page until it is answered.
 */
export default {
  kind: "signup",
  id: "victorias-secret-signup",
  name: "Victoria's Secret",
  startUrl: "https://www.victoriassecret.com/us/account/signin",
  allowedDomains: ["victoriassecret.com"],
  async fill(ctx) {
    await declineCookies(ctx.cdp, { oneTrust: true });
    return fillSteps(ctx, {
      next: /^continue$/i,
      submit: /^continue$/i,
      createPage: /\/account\/create$/,
      signUp: true,
      maxSteps: 4,
    });
  },
} satisfies SignupAdapter;
