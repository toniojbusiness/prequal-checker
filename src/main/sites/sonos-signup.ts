import { clickLink } from "../adapters/kit/links";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Sonos's account pages sign in through login.sonos.com (Okta), by way of its store's
 * Salesforce Commerce Cloud sign-in service: sonos.com/en-us/myaccount ends on "Sign in to
 * Sonos", whose "Create account" link opens "Create Sonos account" (/signin/register): email,
 * password, first and last name, and "Create account" (greyed out until the form is complete),
 * which accepts the Terms of Use and Privacy Statement by the click itself ("By creating an
 * account, I accept the Terms of Use"); there is no terms box. "Sign in" goes back and is never
 * clicked. What follows "Create account" is unseen here.
 */
export default {
  kind: "signup",
  id: "sonos-signup",
  name: "Sonos",
  startUrl: "https://www.sonos.com/en-us/myaccount",
  allowedDomains: ["sonos.com", "salesforce.com"],
  platform: "sfcc",
  async fill(ctx) {
    await clickLink(ctx.cdp, /^create account$/i, 30_000);
    await ctx.cdp.waitFor('input[name="firstName"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
