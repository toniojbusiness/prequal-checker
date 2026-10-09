import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";

/** The create-account form the login page shows once "Create an account" is chosen. */
const FORM = "form.sign-up-form";

/**
 * Guitar Center's login page (/myaccount/login, "My Account") offers "Sign in" and "Create an
 * account" as two radio choices; the second swaps the sign-in form for the create form ("Create
 * a Guitar Center Account"): first and last name, email, a password of at least 8 characters
 * with a number and a letter, and a ticked "Keep me signed in", ending in "Create Account". A
 * reCAPTCHA checkbox sits above the button when the store turns it on (it did while mapping):
 * the user ticks it (captchaAtSubmit) before the run clicks "Create Account". The click agrees to
 * the purchase terms and to receiving Guitar Center's marketing emails, with no box to opt out
 * (the store then records the email consent with Clarip); the choices can be changed later in
 * My Account. Musician's Friend is a separate store with its own accounts
 * (musicians-friend-signup). The cookie banner is modal and answered "Deny Cookies". The home
 * page showed a "Save $5" email-offer pop-up on one load in three while mapping, never the login
 * page.
 */
export default {
  kind: "signup",
  id: "guitar-center-signup",
  name: "Guitar Center",
  startUrl: "https://www.guitarcenter.com/myaccount/login",
  allowedDomains: ["guitarcenter.com"],
  captchaAtSubmit: true,
  async fill(ctx) {
    const { cdp } = ctx;
    await declineCookies(cdp, { reject: /^deny cookies$/i, timeoutMs: 10_000 });
    await cdp.waitFor('label[for="signup"]', 30_000);
    await cdp.click('label[for="signup"]');
    await cdp.waitFor(`${FORM} #firstName`, 15_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
