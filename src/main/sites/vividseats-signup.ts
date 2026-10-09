import { fillSteps } from "../adapters/stepFiller";
import type { AdapterContext, SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";

/** The "New Customer" column of the sign-in page, beside the "Returning Customer" sign-in form. */
const FORM = 'form[data-testid="registration-form"]';

/**
 * In its password mode the form marks its new password as the one already saved
 * (autocomplete="current-password"), which reads as a sign-in form, whose boxes a sign-up never
 * fills. It is the create-account form, so the hint is corrected.
 */
async function markNewPassword(ctx: AdapterContext): Promise<void> {
  await ctx.cdp.evaluate(`document.querySelectorAll('${FORM} input[type="password"][autocomplete="current-password"]').forEach(el => el.setAttribute("autocomplete", "new-password"))`);
}

/**
 * Vivid Seats' sign-in page carries its create-account form ("New Customer") beside the sign-in
 * one: first name, email and an optional ZIP code (a plain box). The site runs passwordless for
 * now: that form's "Continue" creates the account and emails a sign-in link, so there is no
 * password to set. Were the site to switch its passwordless mode off, the same form would add a
 * password twice (see markNewPassword) and an optional marketing-emails box, ending in "Create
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
      beforePage: (ctx) => markNewPassword(ctx),
    });
  },
} satisfies SignupAdapter;
