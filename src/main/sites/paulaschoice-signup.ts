import { closeKlaviyoPopup } from "../adapters/kit/popups";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Paula's Choice (its free Paula's Perks rewards) opens a "Sign In / Create Account" dialog on
 * its account page that asks for the email first; "Continue" looks it up (initiate-login in the
 * site's main.js). A new email gets "Create Account": first and last name, and a reCAPTCHA when
 * the site turns it on, which goes to the user. Its "Create Account" starts the account and
 * emails a link, from which the user finishes it by choosing a password (CreateAccountModal), so
 * the saved password is not used here. The site always sends that request with "subscribe",
 * signing the account up for marketing emails with no way to opt out on the form. The run unticks
 * only optional marketing boxes, so this is unchanged. An email that already has an account gets
 * the dialog's sign-in form instead, with its password box and its one-time-code button. Klaviyo's
 * "Unlock Your Greatest Skin" offer pop-up opens a few seconds into a visit, over the dialog. The
 * page was mapped to its email step; the steps after it come from the site's scripts. Once it is
 * sent, Gmail opens the emailed link in the panel (see SignupAdapter.emailed).
 */
export default {
  kind: "signup",
  id: "paulaschoice-signup",
  name: "Paula's Choice",
  startUrl: "https://www.paulaschoice.com/account",
  allowedDomains: ["paulaschoice.com"],
  emailed: { from: ["paulaschoice.com"], link: "paulaschoice.com" },
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="email"]', 30_000);
    return fillSteps(ctx, {
      next: /^continue$/i,
      submit: /^create account$/i,
      signUp: true,
      maxSteps: 4,
      existingAccount: /\bsign in with (a )?one-?time code\b|\bforgot (your )?password\b/i,
      beforePage: async (ctx) => {
        await closeKlaviyoPopup(ctx);
      },
    });
  },
} satisfies SignupAdapter;
