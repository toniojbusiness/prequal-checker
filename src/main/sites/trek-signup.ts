import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { clickIfShown } from "../adapters/kit/popups";

/**
 * Trek's SAP Commerce store (one Trek account for trekbikes.com and Electra): its login page holds
 * "Returning visitors" sign-in and, beside it, the "New visitors" create form: first and last
 * name, email, a password twice, optional Trek and Electra mailing boxes (unticked) and the
 * required privacy policy box (ticked). "Create an account" stays greyed out until the form is
 * complete, then makes the account. Its Cookiebot dialog covers the form until answered: "Deny"
 * keeps the optional cookies off.
 */
export default {
  kind: "signup",
  id: "trek-signup",
  name: "Trek / Electra",
  startUrl: "https://electra.trekbikes.com/us/en_US/login",
  allowedDomains: ["trekbikes.com"],
  async fill(ctx) {
    const form = 'form:has(input[name="registerPasswordConfirmation"])';
    await ctx.cdp.waitFor(form, 30_000);
    await clickIfShown(ctx.cdp, "#CybotCookiebotDialogBodyButtonDecline", 8000);
    // One form, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
