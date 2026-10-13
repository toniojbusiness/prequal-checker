import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** "Please enter a password between 6 and 16 characters." */
const PASSWORD_RULE = /^.{6,16}$/;

/**
 * Dancewear Solutions (dancewear and costumes), on its own ASP.NET store. Its join page, inside the
 * page-wide form, takes the email twice and one password, with an email-offers box, unticked if
 * the site ticks it; "Sign Up" (a link button) makes the account through the site's membership
 * service and keeps the form showing: only the header's "Sign In" turning into "Sign Out" says the
 * account was made and the browser signed in. An email with an account opens its "email
 * unavailable" dialog.
 */
export default {
  kind: "signup",
  id: "dancewearsolutions-signup",
  name: "Dancewear Solutions",
  startUrl: "https://www.dancewearsolutions.com/myaccount/join.aspx",
  allowedDomains: ["dancewearsolutions.com"],
  category: "retail-apparel",
  async fill(ctx) {
    const form = "div#divJoinUs";
    await ctx.cdp.waitFor(`${form} input#txtPassword`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Dancewear Solutions takes only passwords of 6 to 16 characters");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, madeText: /\bsign out\b/i, maxSteps: 2 });
  },
} satisfies SignupAdapter;
