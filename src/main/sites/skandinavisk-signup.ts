import { withPasswordRule } from "../adapters/kit/password";
import { clickButtonIfShown } from "../adapters/kit/popups";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The close button of its "Become a Skandinavian" newsletter pop-up. */
const POPUP_CLOSE = /^(close|close dialog|close form|×|✕)$/i;
/** Its cookie dialog's only answer besides its preferences page. */
const COOKIES_AGREE = /^i agree$/i;

/**
 * Skandinavisk (Danish home fragrance, its US store), on Salesforce Commerce Cloud. Its log-in page
 * holds, beside the sign-in form, "Register": email and one password; "Create Account" makes the
 * account and agrees to the terms by the click itself. A "Become a Skandinavian" newsletter pop-up
 * covers the form a few seconds after the page loads, and is closed; its cookie dialog, which also
 * covers the create button and offers no refusal beside its preferences, is answered "I Agree".
 */
export default {
  kind: "signup",
  id: "skandinavisk-signup",
  name: "Skandinavisk",
  startUrl: "https://www.skandinavisk.com/en-us/login",
  allowedDomains: ["skandinavisk.com"],
  platform: "sfcc",
  category: "retail-home",
  async fill(ctx) {
    const form = "form.js-register";
    await ctx.cdp.waitFor(`${form} input#registration-form-password`, 30_000);
    // The pop-up shows a few seconds after the page loads, the cookie dialog with it.
    await clickButtonIfShown(ctx.cdp, POPUP_CLOSE, 12_000);
    await clickButtonIfShown(ctx.cdp, COOKIES_AGREE, 5000);
    // The password box's own pattern.
    const run = withPasswordRule(ctx, /^(?=.*\d)(?=.*[a-z])(?=.*[A-Z]).{8,255}$/, "Skandinavisk takes only passwords of 8 or more characters with an upper and a lower case letter and a digit");
    return fillSteps(run, {
      // One page, so there is never a button to advance with.
      next: /(?!)/,
      submit: /^create account$/i,
      signUp: true,
      form,
      maxSteps: 2,
      beforePage: async ({ cdp }) => {
        await clickButtonIfShown(cdp, POPUP_CLOSE, 1000);
        await clickButtonIfShown(cdp, COOKIES_AGREE, 1000);
      },
    });
  },
} satisfies SignupAdapter;
