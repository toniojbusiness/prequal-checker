import { clickButtonIfShown, clickIfShown } from "../adapters/kit/popups";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its "Become an Insider" email pop-up, whose picture covers the form, closed with "No Thanks". */
const SUBSCRIBE_CLOSE = "button.afw-subscribe-popup__close";

/**
 * American Furniture Warehouse (furniture and mattresses), on nopCommerce. Its register page is
 * one form: first and last name, email and the password twice; "Create Account" makes the
 * account. A Usercentrics privacy dialog covers the page until its "OK" is clicked (it offers no
 * refusal), and then the email pop-up is closed.
 */
export default {
  kind: "signup",
  id: "afw-signup",
  name: "American Furniture Warehouse",
  startUrl: "https://www.afw.com/register?returnUrl=%2F",
  allowedDomains: ["afw.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = 'form[action^="/register"]';
    await ctx.cdp.waitFor(`${form} input#Password`, 30_000);
    await clickButtonIfShown(ctx.cdp, /^ok$/i, 10_000);
    await clickIfShown(ctx.cdp, SUBSCRIBE_CLOSE, 8000);
    return fillSteps(ctx, {
      // One page, so there is never a button to advance with.
      next: /(?!)/,
      submit: /^create account$/i,
      signUp: true,
      form,
      maxSteps: 2,
      beforePage: async ({ cdp }) => {
        await clickButtonIfShown(cdp, /^ok$/i, 1000);
        await clickIfShown(cdp, SUBSCRIBE_CLOSE, 1000);
      },
    });
  },
} satisfies SignupAdapter;
