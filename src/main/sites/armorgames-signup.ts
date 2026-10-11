import { withUsernameRule } from "../adapters/kit/username";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The form's username rule, in its own words: "3 to 20 characters. Letters and numbers only." */
const USERNAME_RULE = /^[A-Za-z0-9]{3,20}$/;

/**
 * Armor Games, on its own site. Its email register page is one form: a username (the site offers
 * a random one, typed over with the profile's), email, a password, a required box agreeing to the
 * terms (ticked) and a news box (unticked if the site ticks it). "Register" creates the account;
 * the site then emails a link to verify the address ("You will need to verify your email to
 * activate your account"), which Gmail opens. Its reCAPTCHA v3 scores only.
 */
export default {
  kind: "signup",
  id: "armorgames-signup",
  name: "Armor Games",
  startUrl: "https://armorgames.com/register/email",
  allowedDomains: ["armorgames.com"],
  emailed: { from: ["armorgames.com"], link: "armorgames.com" },
  async fill(ctx) {
    const form = "form:has(#agree-tos)";
    await ctx.cdp.waitFor(form, 30_000);
    const run = withUsernameRule(ctx, USERNAME_RULE, "Armor Games takes only usernames of 3 to 20 letters and numbers");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
