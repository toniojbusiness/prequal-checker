import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its optional salutation, extra address line and phone, and its different-shipping-address box, are left as they are. */
const QUESTIONS: SiteQuestion[] = [
  { id: "salutation", ask: [/\bsalutationid\b/, /^salutation\b/], controls: ["select"], answer: () => leave() },
  { id: "addressLine2", ask: [/\badditionaladdressline1\b/], controls: ["text"], answer: () => leave() },
  { id: "differentShipping", ask: [/\bdifferent shipping address\b/], controls: ["checkbox"], answer: () => leave() },
];

/**
 * deuter (backpacks and sleeping bags), on Shopware 6, US store. Its log-in page holds the sign-in
 * form and, beside it, "Sign up": first and last name, email, the password twice, the address
 * (country United States, state, ZIP, city and street) and "By selecting continue you confirm" its
 * terms, ticked; "Continue" makes the account.
 */
export default {
  kind: "signup",
  id: "deuter-signup",
  name: "deuter",
  startUrl: "https://www.deuter.com/us-en/account/login",
  allowedDomains: ["deuter.com"],
  category: "retail-sports",
  async fill(ctx) {
    const form = "form.register-form";
    await ctx.cdp.waitFor(`${form} input#personalPasswordConfirmation`, 30_000);
    // One page: its "Continue" makes the account.
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
