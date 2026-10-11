import { choice, QUESTIONS as GLOBAL_QUESTIONS, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const globalQuestion = (id: string) => GLOBAL_QUESTIONS.find((q) => q.id === id)!;

const QUESTIONS: SiteQuestion[] = [
  // The required account type: a person's own account is the private one, which hides the company boxes.
  { id: "accountType", ask: [/^[^|]*\| accounttype\b/], controls: ["select"], answer: () => choice(/^(private|personal|customer)/i) },
  // The required "Salutation": "Not specified", "Mrs." or "Mr.", each marked " *".
  { id: "namePrefix", ask: [/^salutation\b/], controls: ["select"], answer: () => choice(/^not specified\b/i) },
  // The state list, named billingAddress[countryStateId] with no label of its own.
  { ...globalQuestion("state"), ask: [/\bcountrystateid\b/] },
];

/**
 * Miniature Market, on its own Shopware storefront. Its register page holds the sign-in forms and
 * the register form: an account type, a salutation (both see QUESTIONS), first and last name, birthday,
 * email, password, the billing address with country and phone, and a box for a different shipping
 * address (left). "Continue" creates the account.
 */
export default {
  kind: "signup",
  id: "miniaturemarket-signup",
  name: "Miniature Market",
  startUrl: "https://www.miniaturemarket.com/account/register",
  allowedDomains: ["miniaturemarket.com"],
  async fill(ctx) {
    const form = "form.register-form";
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
