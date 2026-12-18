import { clickButtonIfShown } from "../adapters/kit/popups";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * ArtistWorks (online music lessons), on its own Nuxt site. Its create page opens on the ways to
 * sign up (Google, Apple, email), since December 2026: "Sign Up With Email" shows the form, email
 * and password; "Create Account" makes the free account (with its free sample lessons) and agrees
 * to the terms by the click itself. Lesson plans are paid separately.
 */
export default {
  kind: "signup",
  id: "artistworks-signup",
  name: "ArtistWorks",
  startUrl: "https://artistworks.com/create-account",
  allowedDomains: ["artistworks.com"],
  category: "education",
  async fill(ctx) {
    const form = 'form:has(input[name="password"])';
    // The form shows only once email is chosen among the ways to sign up.
    await clickButtonIfShown(ctx.cdp, /^sign up with email$/i, 20_000);
    await ctx.cdp.waitFor(`${form} input#password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
