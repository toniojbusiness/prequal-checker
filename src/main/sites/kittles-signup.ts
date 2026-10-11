import { check, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { clickIfShown } from "../adapters/kit/popups";

/**
 * Its required "* You consent to use your Name and Email address to add products to your
 * favorites..." box agrees to how the account keeps your details: Register does nothing until it is
 * ticked.
 */
const QUESTIONS: SiteQuestion[] = [{ id: "termsAgreement", ask: [/^\* you consent to use your name and email address\b/, /chkbxconsent/], controls: ["checkbox"], answer: () => check() }];

/**
 * Kittle's Furniture's own site (Epiphany): name, address, ZIP, phone, email, password, an offers
 * box, unticked, and a consent box; "Register" makes it. The page's search box shares its form.
 */
export default {
  kind: "signup",
  id: "kittles-signup",
  name: "Kittle's",
  startUrl: "https://www.kittles.com/createaccount.aspx",
  allowedDomains: ["kittles.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form#mainForm input#password', 30_000);
    // A Magnific pop-up (an offer) can cover the Register button: closed by its own cross.
    await clickIfShown(ctx.cdp, ".mfp-wrap .mfp-close", 8000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^register$/i,
      signUp: true,
      questions: QUESTIONS,
      // The pop-up can come back while the page is filled.
      beforePage: async ({ cdp }) => {
        await clickIfShown(cdp, ".mfp-wrap .mfp-close", 1000);
      },
      form: "form#mainForm",
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
