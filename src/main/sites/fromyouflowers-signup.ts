import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * From You Flowers' own site: its "Sign Up" page asks the email and password, each twice; "Sign
 * Up" creates the account and agrees to the Terms of Service by the click itself. The footer's
 * email-list box has a form of its own. The page carries an invisible reCAPTCHA, which asks
 * nothing.
 */
export default {
  kind: "signup",
  id: "fromyouflowers-signup",
  name: "From You Flowers",
  startUrl: "https://www.fromyouflowers.com/register.htm",
  allowedDomains: ["fromyouflowers.com"],
  async fill(ctx) {
    const form = 'form:has(input[name="emailConfirmation"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
