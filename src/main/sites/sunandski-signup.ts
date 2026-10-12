import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { clickIfShown } from "../adapters/kit/popups";

/**
 * Sun & Ski Sports' own Odoo store: name, email and password twice; "Sign up" makes the account. A
 * Cookiebot dialog covers the form first.
 */
export default {
  kind: "signup",
  id: "sunandski-signup",
  name: "Sun & Ski Sports",
  startUrl: "https://www.sunandski.com/web/signup",
  allowedDomains: ["sunandski.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form.oe_signup_form input#confirm_password', 30_000);
    // Its Cookiebot dialog covers the form until answered: "Deny" keeps the optional cookies off.
    await clickIfShown(ctx.cdp, '#CybotCookiebotDialog button[id*="Decline"], #CybotCookiebotDialog a[id*="Decline"], #CybotCookiebotDialogBodyButtonDecline', 10_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form.oe_signup_form', maxSteps: 2 });
  },
} satisfies SignupAdapter;
