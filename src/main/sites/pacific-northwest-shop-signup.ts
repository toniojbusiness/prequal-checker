import { choice, leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its optional company and province boxes, left empty, and its emailing choice, kept at no. */
const QUESTIONS: SiteQuestion[] = [
  { id: "optional", ask: [/\bcompany\b/i, /\bprovince\b/i, /^other\b/i], controls: ["text"], answer: () => leave() },
  { id: "emailing", ask: [/\be-?mail(ing)?s?\b.*\b(list|offers|news)/i, /\bsend me\b/i], controls: ["radio", "select"], answer: () => choice(/^no\b/i) },
];

/**
 * Pacific Northwest Shop (Northwest gifts and foods, Seattle), on its own site: its account page's
 * create form (beside the sign-in form, never filled) asks the email, the password twice, the
 * name, a phone and the address (United States); "Create My Account" creates it.
 */
export default {
  kind: "signup",
  id: "pacific-northwest-shop-signup",
  name: "Pacific Northwest Shop",
  startUrl: "https://www.pacificnorthwestshop.com/my-account.html",
  allowedDomains: ["pacificnorthwestshop.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = 'form:has(input[name="createEmail"])';
    await ctx.cdp.waitFor(`${form} input[name="password2"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create my account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
