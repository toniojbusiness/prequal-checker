import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Sykes Holiday Cottages (UK and Ireland holiday-cottage rentals), on its own site:
 * /account/register asks the email and a password, with the email, phone, SMS and post
 * notification choices left off; "Create my Sykes account" (greyed out until both are typed)
 * creates the account and emails a link to verify the email (/account/email_sent), opened from
 * Gmail.
 */
export default {
  kind: "signup",
  id: "sykescottages-signup",
  name: "Sykes Holiday Cottages",
  startUrl: "https://www.sykescottages.co.uk/account/register",
  allowedDomains: ["sykescottages.co.uk"],
  category: "travel",
  emailed: { from: ["sykescottages.co.uk"], link: "sykescottages.co.uk" },
  async fill(ctx) {
    const form = 'form[action="/account/register"]';
    await declineCookies(ctx.cdp);
    await ctx.cdp.waitFor(`${form} #register-password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create my sykes account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
