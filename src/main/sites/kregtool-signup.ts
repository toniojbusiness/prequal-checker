import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Kreg Tool (woodworking jigs), on Salesforce Commerce Cloud. Its register page's create form:
 * first and last name, a phone (required; it sends no code), the email twice, the password twice,
 * and "Sign up to receive tips & tricks", which the site ticks, unticked; "Create Account" makes
 * the account. Its cookie bar is declined.
 */
export default {
  kind: "signup",
  id: "kregtool-signup",
  name: "Kreg Tool",
  startUrl: "https://www.kregtool.com/login?action=register",
  allowedDomains: ["kregtool.com"],
  platform: "sfcc",
  category: "retail-tools",
  async fill(ctx) {
    const form = "form.registration";
    await ctx.cdp.waitFor(`${form} input#registration-form-password-confirm`, 30_000);
    await declineCookies(ctx.cdp);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
