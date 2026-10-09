import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";

/** The "New Customer" column of the sign-in page, beside the "Returning Customer" sign-in form. */
const FORM = 'form[data-testid="registration-form"]';

/**
 * Vivid Seats' sign-in page carries its create-account form ("New Customer") beside the sign-in
 * one: first name, email and an optional ZIP code (a plain box). The site runs passwordless for
 * now: that form's "Continue" creates the account and emails a sign-in link, so there is no
 * password to set. Were the site to switch its passwordless mode off, the same form would add a
 * password twice (marked as a saved one, autocomplete="current-password", which a form with a
 * name doesn't read as a sign-in for) and an optional marketing-emails box, ending in "Create
 * Account"; both buttons count. An email that already has an account gets "There is already an
 * account with this email." The scan is kept to that form, away from the sign-in form's own
 * "Continue". The cookie banner is answered with "Reject Non-Essential Cookies". Mapped with
 * --explore and the page's script.
 */
export default {
  kind: "signup",
  id: "vividseats-signup",
  name: "Vivid Seats",
  startUrl: "https://www.vividseats.com/login",
  allowedDomains: ["vividseats.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor(`${FORM} input#registrationEmail`, 30_000);
    await declineCookies(ctx.cdp, { reject: /^reject non-essential cookies$/i, timeoutMs: 10_000 });
    return fillSteps(ctx, {
      // One step: "Continue" is the create button.
      next: /(?!)/,
      submit: /^(continue|create account)$/i,
      signUp: true,
      form: FORM,
      existingAccount: /\bthere is already an account with this e-?mail\b/i,
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
