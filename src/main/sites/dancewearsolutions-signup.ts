import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Dancewear Solutions (dancewear and costumes), on its own ASP.NET store. Its join page, inside the
 * page-wide form, takes the email twice and one password, with an email-offers box, unticked if
 * the site ticks it; "Sign Up" (a link button) makes the account.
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
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
