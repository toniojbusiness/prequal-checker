import { declineCookies } from "../adapters/kit/cookieBanner";
import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The decline button of Klaviyo's "20% off your first order" email pop-up, which covers the form. */
const NO_THANKS = /^no thanks, i[’']ll pay full price\.?$/i;

/**
 * Morphe keeps Shopify's classic customer accounts: /account/register is one form with first and
 * last name, email and password, and an optional email-offers box (left as it is), ending in
 * "Create". The page opens Klaviyo's 20%-off email pop-up first, which "No Thanks" closes for the
 * rest of the visit, then its cookie banner. The footer's newsletter has its own email box, so
 * the scan is kept to the account form. The page tries to open shop.app's Shop sign-up check;
 * that navigation is blocked and the form works without it. Shopify may ask for an hCaptcha
 * after the create click, which goes to the user.
 */
export default {
  kind: "signup",
  id: "morphe-signup",
  name: "Morphe",
  startUrl: "https://www.morphe.com/account/register",
  allowedDomains: ["morphe.com"],
  async fill(ctx) {
    // The pop-up shows a moment after the page loads, and not at all once declined.
    await clickButton(ctx.cdp, NO_THANKS, 10_000).catch(() => undefined);
    await declineCookies(ctx.cdp);
    return fillSteps(ctx, {
      // One page, so there is never a button to advance with.
      next: /(?!)/,
      submit: /^create$/i,
      signUp: true,
      form: "form#create_customer",
      maxSteps: 2,
      beforePage: async ({ cdp }, scan) => {
        if (scan.buttons.some((b) => NO_THANKS.test(b.text))) await clickButton(cdp, NO_THANKS, 3000).catch(() => undefined);
      },
    });
  },
} satisfies SignupAdapter;
