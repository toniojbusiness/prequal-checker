import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its optional phone and address are left empty, and so is its hidden "postal_code_" box, a trap for bots. */
const QUESTIONS: SiteQuestion[] = [
  { id: "honeypot", ask: [/\bpostal_code_/], controls: ["text"], answer: () => leave() },
  { id: "optionalAddress", ask: [/\b(phone|address_line[123]|city|province|state_id|zip|country_id)\b/], controls: ["text", "select"], answer: () => leave() },
];

/**
 * Cross My Heart Scent Company (candles and home fragrance, Cleburne, Texas), on ShopWired: its
 * create page asks the first and last name, email and the password twice, with an optional phone
 * and address (left empty) and a marketing box, unticked if the site ticks it; "Create Your
 * Account" makes the account.
 */
export default {
  kind: "signup",
  id: "cross-my-heart-signup",
  name: "Cross My Heart Scent Company",
  startUrl: "https://www.crossmyheartscentcompany.com/account/create",
  allowedDomains: ["crossmyheartscentcompany.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = "form.account-create";
    await ctx.cdp.waitFor(`${form} input[name="password_confirm"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create your account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
