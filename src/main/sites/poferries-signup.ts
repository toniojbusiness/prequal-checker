import { declineCookies } from "../adapters/kit/cookieBanner";
import { clickLink } from "../adapters/kit/links";
import { clickIfShown } from "../adapters/kit/popups";
import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The form's password rule, from its own list: 8 or more characters with a capital, a digit and a symbol. */
const PASSWORD_RULE = /^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;

/**
 * P&O Ferries (UK and Europe ferries since 1837), on its own Sitecore site: the home page's
 * sign-in dialog (#signup-popup) holds the "Register" form: first name, the email and a password,
 * an offers switch and its email and post boxes (left off), and the "I agree to the Terms of
 * Service" box, ticked; "Continue" creates the account. The dialog's sign-in and guest forms are
 * never filled. Its Cookiebot consent dialog ("Deny", "Customise", "Allow all") shows a few
 * seconds after the page and covers the form; it is answered "Deny".
 */
export default {
  kind: "signup",
  id: "poferries-signup",
  name: "P&O Ferries",
  startUrl: "https://www.poferries.com/en",
  allowedDomains: ["poferries.com"],
  category: "travel",
  async fill(ctx) {
    const form = "form#frmRegister";
    await declineCookies(ctx.cdp);
    await ctx.cdp.waitUntil("window.jQuery && document.querySelector('#signup-popup')", 30_000, "the sign-in dialog");
    await ctx.cdp.evaluate("(jQuery('#signup-popup').modal('show'), true)");
    if (!(await ctx.cdp.exists(`${form} #Password`))) await clickLink(ctx.cdp, /^(register|create (an |your )?account|sign up)$/i);
    await ctx.cdp.waitFor(`${form} #Password`, 15_000);
    // Cookiebot's consent dialog, which can show late and covers the form.
    await clickIfShown(ctx.cdp, "#CybotCookiebotDialogBodyButtonDecline", 15_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "P&O Ferries takes only passwords of 8 or more characters with a capital, a digit and a symbol");
    // One page, so there is never a button to advance with.
    return fillSteps(run, {
      next: /(?!)/,
      submit: /^continue$/i,
      signUp: true,
      form,
      maxSteps: 2,
      beforePage: async ({ cdp }) => {
        await clickIfShown(cdp, "#CybotCookiebotDialogBodyButtonDecline", 1000);
      },
    });
  },
} satisfies SignupAdapter;
