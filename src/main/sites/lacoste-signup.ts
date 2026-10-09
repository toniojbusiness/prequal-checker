import { closeOfferPopup } from "../adapters/kit/overlays";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Lacoste (US) signs in and signs up from one email-first page; its own "Create an account"
 * link opens that page at its sign-up step, which this starts from: the email, a password
 * (at least 10 characters, with an upper- and a lower-case letter, a digit and a special
 * character) and its confirmation, an optional title (MRS, MS, MR), left, first and last name,
 * an optional phone (only formatted as typed, it unlocks nothing) and birthday, a news box,
 * left as it is, and a required box accepting the terms of Le Club Lacoste, the free loyalty
 * program, and the privacy policy. "Create my account" sends the form to the site's script;
 * what it shows next was not seen while mapping. Attentive's text-offers pop-up opens over the
 * page a few seconds in. Didomi's cookie bar along the bottom covers nothing and is left.
 */
export default {
  kind: "signup",
  id: "lacoste-signup",
  name: "Lacoste",
  startUrl: "https://www.lacoste.com/us/authentication?step=signup",
  allowedDomains: ["lacoste.com"],
  async fill(ctx) {
    const form = 'form:has(#signin_signup-firstName)';
    await ctx.cdp.waitFor(form, 30_000);
    await closeOfferPopup(ctx);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create my account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
