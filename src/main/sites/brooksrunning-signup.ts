import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { closeOfferPopup } from "../adapters/kit/overlays";

/**
 * Brooks Running's registration page ("Become a member") is one form: first and last name, email
 * and a password of at least 10 characters, then an email-marketing box the site ticks itself,
 * which is unticked. "SIGN UP" creates the account and, by the click itself, agrees to the Terms
 * and joins the free Brooks Run Club. The page loads reCAPTCHA v3 (api.js?render=<site key>),
 * which scores the visit in the background and asks nothing. The footer's newsletter box has its
 * own email box and "Submit Sign up Form" button, outside the form. Attentive's text-offers
 * pop-up can open over the page.
 */
export default {
  kind: "signup",
  id: "brooksrunning-signup",
  name: "Brooks Running",
  startUrl: "https://www.brooksrunning.com/en_us/account-registration/",
  allowedDomains: ["brooksrunning.com"],
  platform: "sfcc",
  async fill(ctx) {
    const form = 'form:has(input[name="dwfrm_profile_customer_firstname"])';
    await ctx.cdp.waitFor(form, 30_000);
    await closeOfferPopup(ctx);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
