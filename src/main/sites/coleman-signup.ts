import { clickLink } from "../adapters/kit/links";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Coleman (camping gear; Newell Brands'), on Salesforce Commerce Cloud. Its header's account link
 * opens a sign-in panel on the page, and its "Create Account" link the create form: first and last
 * name, email, one password, and marketing email and SMS boxes, unticked if the site ticks them;
 * "Create Account" makes the account.
 */
export default {
  kind: "signup",
  id: "coleman-signup",
  name: "Coleman",
  startUrl: "https://www.coleman.com/",
  allowedDomains: ["coleman.com"],
  platform: "sfcc",
  category: "retail-sports",
  async fill(ctx) {
    await clickLink(ctx.cdp, /^(sign in|log ?in|my account|account)$/i);
    await clickLink(ctx.cdp, /^create (an )?account$/i);
    const form = 'form:has(input[name="dwfrm_profile_login_password"])';
    await ctx.cdp.waitFor(`${form} input[name="dwfrm_profile_login_password"]`, 30_000);
    // One step, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
