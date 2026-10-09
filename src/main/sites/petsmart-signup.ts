import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * PetSmart's "Create a Treats Rewards account" page (the sign-in page's "Create account") asks
 * for first and last name, the email, a password (at least 8 characters, with a letter and an
 * upper-case letter, digit or special character) and a phone number, which the form's script
 * requires though the page doesn't mark it. Six "Who do you love?" pet tiles, an emails box the
 * page ticks itself and a marketing-texts box are all left as they are, so the account signs
 * up for PetSmart's offer emails unless the user unticks that box. "Create account" agrees to
 * the Treats Rewards terms by the click itself and, once the account is made, moves on to the
 * account's "about you" page. The site looks the email up as it is typed: for a known one it
 * shows "An account already exists with this email address." under the box and "Create account"
 * does nothing, which goes to the user. The header's search box is a form of its own, so only
 * the account form is filled.
 */
export default {
  kind: "signup",
  id: "petsmart-signup",
  name: "PetSmart",
  startUrl: "https://www.petsmart.com/create-account",
  allowedDomains: ["petsmart.com"],
  async fill(ctx) {
    const form = 'form:has(input[name="isDogPreferred"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
