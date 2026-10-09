import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = 'form:has(input[name="razerId"])';

/**
 * A Razer account is a Razer ID, "a unified account for all Razer services", created on
 * razerid.razer.com/new (the Log In page's "Create Razer ID"). Its form says "All fields are
 * required", though it marks none: a Razer ID ("your gamer name"), which the profile has none
 * of and which goes to the user, a location (already "United States of America"), a birthday
 * (MM/DD/YYYY), email and password, and two "Sign up for Razer emails" boxes ("Razer
 * Announcements", "Razer Gold & Silver"), left as they are. "ACCEPT AND CREATE" (greyed out
 * until the form is complete) accepts the Terms of Service, Razer Silver Terms and Privacy
 * Policy by the click itself; there is no terms box. Above it sits an hCaptcha checkbox, seen on
 * every load, which the run leaves for the user to tick once the form is filled. The social
 * sign-ins are never clicked, and the cookie banner is answered "Do Not Track". What follows
 * the create button is unseen here.
 */
export default {
  kind: "signup",
  id: "razer-signup",
  name: "Razer",
  startUrl: "https://razerid.razer.com/new",
  allowedDomains: ["razer.com"],
  captchaAtSubmit: true,
  async fill(ctx) {
    await ctx.cdp.waitFor(`${FORM} input[name="password"]`, 30_000);
    await declineCookies(ctx.cdp, { reject: /^do not track$/i });
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^accept and create$/i,
      signUp: true,
      form: FORM,
      blockers: [{ selector: `${FORM} input[name="razerId"]`, what: "a Razer ID (your gamer name) for the account" }],
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
