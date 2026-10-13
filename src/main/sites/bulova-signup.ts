import { clickLink } from "../adapters/kit/links";
import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Bulova (watches; the Citizen Watch group's US store), on Salesforce Commerce Cloud. Its log-in page's "Create Account" shows
 * the create form on the page: first and last name, phone, the email twice, the password twice and
 * a promotions box, unticked if the site ticks it; "Create Account" makes the account.
 */
export default {
  kind: "signup",
  id: "bulova-signup",
  name: "Bulova",
  startUrl: "https://www.bulova.com/us/en/login/",
  allowedDomains: ["bulova.com"],
  platform: "sfcc",
  category: "retail-jewelry",
  async fill(ctx) {
    // Its "Create Account" is a link on some loads and a button on others.
    await clickButton(ctx.cdp, /^create (an )?account$/i, 5000).catch(() => clickLink(ctx.cdp, /^create (an )?account$/i));
    const form = 'form:has(input[name="dwfrm_profile_login_passwordconfirm"])';
    await ctx.cdp.waitFor(`${form} input[name="dwfrm_profile_login_passwordconfirm"]`, 30_000);
    // One step, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
