import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Landal GreenParks (holiday parks in the Netherlands, Belgium, Germany, Austria, the UK and
 * more), on its own site's web components: /my-account/register asks the email and a password,
 * the gender (Man, Woman or No choice), first name, an optional name prefix (left empty), last
 * name and the password again, with an opt-in box (left unticked) and the conditions box,
 * ticked; the form's create button creates the account. Roompot's site shows the same form for
 * the same account, so only Landal is a site.
 */
export default {
  kind: "signup",
  id: "landal-signup",
  name: "Landal GreenParks",
  startUrl: "https://www.landal.com/my-account/register",
  allowedDomains: ["landal.com"],
  category: "travel",
  async fill(ctx) {
    // Its cookie banner's buttons can be gone again by the time they are clicked.
    await declineCookies(ctx.cdp).catch(() => undefined);
    await ctx.cdp.waitFor('input[slot="new-password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^(create (an |my )?account|register|sign up)$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
