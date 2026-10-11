import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * New Balance's login page has a "Create account" tab (a link, #register): first and last name,
 * email, password, an optional mobile number, an email-offers box left as it is, and a required
 * box agreeing to the terms ("By checking the box, you are creating an account with New Balance
 * and you agree to the Terms & Conditions"). "Create account" stays greyed out until it's ticked.
 * The footer's "Sign up" button is the newsletter's, never clicked.
 */
export default {
  kind: "signup",
  id: "new-balance-signup",
  name: "New Balance",
  startUrl: "https://www.newbalance.com/login/",
  allowedDomains: ["newbalance.com"],
  platform: "sfcc",
  async fill(ctx) {
    // A click before the page's scripts have started does nothing, so click until the tab opens.
    const form = 'input[name="dwfrm_profile_customer_firstname"]';
    for (let attempt = 0; attempt < 5 && !(await ctx.cdp.exists(form)); attempt++) {
      await ctx.cdp.click('a#register-tab[href$="#register"]', 30_000);
      await ctx.cdp.waitFor(form, 4000).catch((err: unknown) => {
        if (!(err instanceof Error && err.message.startsWith("Timed out"))) throw err;
      });
    }
    await ctx.cdp.waitFor(form, 4000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
