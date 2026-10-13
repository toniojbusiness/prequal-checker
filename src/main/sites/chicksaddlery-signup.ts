import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Miva's answer when it turns the account down (its reCAPTCHA check among the reasons), shown over
 * the form it sends back: the account wasn't made, so the run goes to the user.
 */
const REFUSED = { text: /\bthe requested action cannot be performed at this time\b/i, what: "another try later (it turned the account down)" };

/**
 * Chicks Discount Saddlery (tack shop), on its own Miva store: email, the password twice, then the
 * ship-to and bill-to name, email, phone and address (each with a "same as" box, left as it is);
 * "Save" makes the account. The page's reCAPTCHA is invisible.
 */
export default {
  kind: "signup",
  id: "chicksaddlery-signup",
  name: "Chicks Discount Saddlery",
  startUrl: "https://www.chicksaddlery.com/create-an-account",
  allowedDomains: ["chicksaddlery.com"],
  category: "retail-sports",
  async fill(ctx) {
    const form = "form#js-acad-form";
    await ctx.cdp.waitFor(`${form} input#Customer_VerifyPassword`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^save$/i, signUp: true, form, blockers: [REFUSED], maxSteps: 2 });
  },
} satisfies SignupAdapter;
