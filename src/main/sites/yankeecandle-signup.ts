import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { closeOfferPopup } from "../adapters/kit/overlays";

/**
 * A free Yankee Candle account is a Fragrance Family Rewards membership. "?modal=register" opens
 * the site's "Create an Account" dialog over the home page (the sign-in dialog's "New to Yankee
 * Candle? Create an Account" opens the same one): first and last name, email and password (8 or
 * more characters with a number, upper and lower case and a symbol), then an optional box for
 * marketing texts, left as it is. "Create Account" creates the account and, by the click itself,
 * joins the Rewards Program and agrees to receive Yankee Candle's marketing emails, with no box
 * to opt out of them on the form (they can be turned off afterwards in the account). The run
 * unticks only optional marketing boxes, so this is unchanged. The footer's "Email Sign Up" box
 * has its own "Sign Up" button, outside the dialog. Attentive's text-offers pop-up opens over the
 * dialog.
 */
export default {
  kind: "signup",
  id: "yankeecandle-signup",
  name: "Yankee Candle",
  startUrl: "https://www.yankeecandle.com/?modal=register",
  allowedDomains: ["yankeecandle.com"],
  async fill(ctx) {
    const form = 'form:has(input[name="registerFirstName"])';
    await ctx.cdp.waitFor(form, 30_000);
    await closeOfferPopup(ctx);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
