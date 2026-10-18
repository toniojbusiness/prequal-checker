import { choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its customer preference (Delivery or Pickup) is Pickup. */
const QUESTIONS: SiteQuestion[] = [{ id: "customerPreference", ask: [/^customer preference\b/, /\bcustomerpreference\b/], controls: ["select"], answer: () => choice(/^pickup customer$/i) }];

/**
 * Dimitri's Diner (a family diner, Ridgefield, Connecticut), on its own ordering site. Its register
 * page is one form: country (US only), first and last name, the street address, city, state and
 * ZIP, phone, email, a password and a customer preference (Pickup); "Submit" makes the
 * online-ordering account.
 */
export default {
  kind: "signup",
  id: "dimitris-diner-signup",
  name: "Dimitri's Diner",
  startUrl: "https://www.dimitrisdiner.com/register",
  allowedDomains: ["dimitrisdiner.com"],
  category: "dining",
  async fill(ctx) {
    // Its markup closes the form early, so "Submit" lies beside it, not in it: the box around both.
    const form = `div.form-border:has(form[action="register"])`;
    await ctx.cdp.waitFor(`${form} select[name="customerpreference"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
