import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { handOffIfBlocked } from "../adapters/guards";
import { clickIfShown } from "../adapters/kit/popups";
import type { Cdp } from "../cdp";

/** The create-account form, apart from the cookie bar laid over it. */
const FORM = "#kc-register-form";

/** The site's password rule: at least 8 characters, with a letter and a number. */
const PASSWORD_RULE = /^(?=.*[a-z])(?=.*\d).{8,}$/i;

/**
 * Answers the cookie bar ("Cinemark uses cookies on this website ... or Opt-Out of them") with
 * the choice that shares the least, if it shows within `timeoutMs`: its "Opt-Out" link opens
 * "Manage preferences", whose "Accept necessary" refuses every optional category. Its "x" and a
 * click anywhere outside it accept them all, so it is answered before anything is clicked.
 */
async function optOutOfCookies(cdp: Cdp, timeoutMs: number): Promise<void> {
  if (await clickIfShown(cdp, '#cc-main a[data-cc="show-preferencesModal"]', timeoutMs)) {
    await clickButton(cdp, /^accept necessary$/i, 5000);
  }
}

/**
 * Cinemark's "Create an Account" (www.cinemark.com/Membership/Register) leads to its Keycloak
 * sign-up page on id.cinemark.com, "Create a New Account", which also joins the free Cinemark
 * Movie Rewards program: email and its confirmation, password and its confirmation, first and
 * last name, phone number and ZIP code (both optional plain boxes, which unlock nothing), and
 * "I have read and agree to the Cinemark Movie Rewards Terms & Conditions and Cinemark Privacy
 * Notice and acknowledge that I am at least 16 years of age", which is ticked and enables
 * "Create Account". That button creates the account. The page has no CAPTCHA. A known email is
 * refused with Keycloak's "Email already exists." Cloudflare's check showed on none of 4 loads
 * in the app (it did in a separate automated Chrome), handed to the user if it does.
 */
export default {
  kind: "signup",
  id: "cinemark-signup",
  name: "Cinemark",
  startUrl: "https://www.cinemark.com/Membership/Register",
  allowedDomains: ["cinemark.com"],
  async fill(ctx) {
    const { cdp } = ctx;
    await handOffIfBlocked(ctx);
    await cdp.waitFor(`${FORM} #password-confirm`, 30_000);
    // The bar shows only until it is answered once, a moment after the page loads.
    await optOutOfCookies(cdp, 8000);
    // Another saved password would be refused, so the user picks one for this site.
    const fits = PASSWORD_RULE.test(ctx.profile.accountPassword);
    if (!fits) ctx.log("Cinemark takes only passwords of at least 8 characters with a letter and a number, and your saved password isn't one, so choose one for this site");
    const run = fits ? ctx : { ...ctx, profile: { ...ctx.profile, accountPassword: "" } };
    // One page, so there is never a button to advance with.
    return fillSteps(run, {
      next: /(?!)/,
      submit: /^create account$/i,
      signUp: true,
      form: FORM,
      existingAccount: /\bemail already exists\b/i,
      maxSteps: 2,
      beforePage: async ({ cdp }) => {
        await optOutOfCookies(cdp, 500);
      },
    });
  },
} satisfies SignupAdapter;
