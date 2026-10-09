import { closeOfferPopup } from "../adapters/kit/overlays";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Bergdorf Goodman's register page is one form: first and last name, email, password twice (more
 * than 9 characters, letters and numbers, upper and lower case, a special character, no more than
 * 2 repeated in a row), an optional birth month and day, and an optional "Mostly interested in"
 * choice, ending in "REGISTER", which agrees to the terms by the click itself. DataDome often
 * checks the browser before the page: here the check clears within seconds or never does (still
 * there after 75 s on 2 of 3 runs), and one that stays goes to the user, as its CAPTCHA does when
 * it shows one in the page's place. Attentive's text-offers pop-up opens over the form a few
 * seconds in and takes the keyboard focus, so the boxes typed into after it opened kept nothing:
 * it is closed first, and again on each step if it opens late.
 */
export default {
  kind: "signup",
  id: "bergdorf-goodman-signup",
  name: "Bergdorf Goodman",
  startUrl: "https://www.bergdorfgoodman.com/e/register",
  allowedDomains: ["bergdorfgoodman.com"],
  async fill(ctx) {
    await closeOfferPopup(ctx);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^register$/i,
      signUp: true,
      form: 'form:has([name="confirmPassword"])',
      maxSteps: 2,
      beforePage: (ctx) => closeOfferPopup(ctx, 1000),
    });
  },
} satisfies SignupAdapter;
