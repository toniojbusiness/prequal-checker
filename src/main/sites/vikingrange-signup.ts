import { choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const QUESTIONS: SiteQuestion[] = [
  // The required "I am a...": Homeowner, Designer, Builder / Specifier, Architect, Dealer, Media or
  // Other. A homeowner by the profile's housing, else Other.
  {
    id: "customerType",
    ask: [/\bviking_customer_identification\b/],
    controls: ["radio"],
    answer: (p) => choice(p.housingStatus === "own" ? /^homeowner$/i : /^other$/i),
  },
  // "E-Mail Updates": "I Wish To Subscribe" or "No Thanks".
  { id: "emailUpdates", ask: [/\bviking_marketing_contact\b/], controls: ["radio"], answer: () => choice(/^no thanks$/i) },
];

/** "Register My Account" is a link without an address, so it is marked as the button it is. */
const MARK_SUBMIT = `document.querySelector("a.contact-form-submit")?.setAttribute("role", "button")`;

/**
 * Viking Range, on its own site. Its register page is one form: email, the password twice, first
 * and last name, a full address with country, phone, "I am a..." and "E-Mail Updates" (see
 * QUESTIONS). "Register My Account" (see MARK_SUBMIT) creates the account.
 */
export default {
  kind: "signup",
  id: "vikingrange-signup",
  name: "Viking Range",
  startUrl: "https://vikingrange.com/account/register",
  allowedDomains: ["vikingrange.com"],
  async fill(ctx) {
    const form = 'form:has(input[name="password_confirm"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, {
      next: /(?!)/,
      submit: /^register my account$/i,
      signUp: true,
      form,
      questions: QUESTIONS,
      beforePage: async ({ cdp }) => {
        await cdp.evaluate(MARK_SUBMIT);
      },
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
