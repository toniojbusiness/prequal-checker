import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Landal GreenParks (holiday parks in the Netherlands, Belgium, Germany, Austria, the UK and
 * more), on its own site's web components: /my-account/register asks the email first ("Next"),
 * then the password, the gender (Man, Woman or No choice), first name, an optional name prefix
 * (left empty), last name and the password again, with an opt-in box (left unticked) and the
 * conditions box, ticked; the form's create button creates the account and opens its "Activate
 * account" page, whose code is emailed and read from Gmail. The footer's newsletter
 * box is outside the form and never filled. Its cookie banner is answered "Reject all cookies".
 * Roompot's site shows the same form for the same account, so only Landal is a site.
 */
export default {
  kind: "signup",
  id: "landal-signup",
  name: "Landal GreenParks",
  startUrl: "https://www.landal.com/my-account/register",
  allowedDomains: ["landal.com"],
  category: "travel",
  emailed: { from: ["landal.com"], confirm: /^(activate( (my |your )?account)?|confirm|verify|submit|continue|next)$/i },
  async fill(ctx) {
    // The register component, which holds its boxes as slotted children.
    const form = '*:has(> input[slot="username"])';
    // Its banner can save the choice itself and go before its button is clicked.
    await declineCookies(ctx.cdp, { reject: /^reject all cookies$/i }).catch(() => undefined);
    await ctx.cdp.waitFor('input[slot="username"]', 30_000);
    return fillSteps(ctx, { next: /^next$/i, submit: /^(create (an |my )?account|register|sign up)$/i, signUp: true, form, maxSteps: 4 });
  },
} satisfies SignupAdapter;
