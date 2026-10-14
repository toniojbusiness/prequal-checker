import { declineCookies } from "../../adapters/kit/cookieBanner";
import { fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/**
 * A CherryRoad Media newspaper's free account, on the paper's own WordPress site with CherryRoad's
 * paywall plugin (so one account per paper): /signup/ "Create New Account" asks first and last
 * name, the email twice, an optional username and the password twice, with a required "I agree
 * to the Terms and Conditions" box, ticked. "Submit" creates the account; no price or card is
 * asked. A paper's cookie dialog (the Times-Gazette's) is answered "Accept necessary".
 */
export function cherryroadSignup(id: string, name: string, domain: string): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://www.${domain}/signup/`,
    allowedDomains: [domain],
    category: "entertainment",
    async fill(ctx) {
      await declineCookies(ctx.cdp, { reject: /^accept necessary$/i });
      const form = "form#signup_form";
      await ctx.cdp.waitFor(`${form} #password2`, 30_000);
      // One page, so there is never a button to advance with.
      return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, form, maxSteps: 2 });
    },
  };
}
