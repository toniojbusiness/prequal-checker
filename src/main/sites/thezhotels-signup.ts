import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The Z Hotels (London and UK city hotels) and its free "Z member" club, on its own booking site:
 * /loyalty/signup asks first and last name, the email, a phone number and a password (its label
 * repeats "Phone Number"), with the "I agree to Terms and Conditions" box, ticked; "SIGN UP"
 * creates the membership.
 */
export default {
  kind: "signup",
  id: "thezhotels-signup",
  name: "The Z Hotels",
  startUrl: "https://bookings.thezhotels.com/loyalty/signup",
  allowedDomains: ["thezhotels.com"],
  category: "travel",
  async fill(ctx) {
    const form = 'form:has(input[name="termsAndConditions"])';
    await ctx.cdp.waitFor(`${form} input[name="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
