import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Fleaflicker (free fantasy football, baseball, basketball and hockey leagues), on its own site:
 * /nfl/signup asks the email, the password twice and a display name, with "Keep me signed in"
 * left as it is; "Start Playing!" creates the account and agrees to the terms by the click itself
 * ("By clicking the button, you agree to our Terms of Service").
 */
export default {
  kind: "signup",
  id: "fleaflicker-signup",
  name: "Fleaflicker",
  startUrl: "https://www.fleaflicker.com/nfl/signup",
  allowedDomains: ["fleaflicker.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = 'form[action="/nfl/signup"]';
    await ctx.cdp.waitFor(`${form} input[name="passwordAgain"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^start playing!?$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
