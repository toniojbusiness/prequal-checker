import { choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Order confirmations by email, and no promotions. */
const QUESTIONS: SiteQuestion[] = [
  { id: "confirmMethod", ask: [/^confirmation method\b/], controls: ["select"], answer: () => choice(/^email$/i) },
  { id: "promoMethod", ask: [/^receive promotions\b/], controls: ["select"], answer: () => choice(/^none$/i) },
];

/**
 * Casa Romero (a Mexican restaurant, East Alton, Illinois), on Ordello's online ordering: its
 * create page asks the name, a phone (no code is texted), email, the password twice, how order
 * confirmations come (Email) and promotions (None), and the address; "Signup" makes the account.
 * Its promotions list shares the confirmation list's id, so it is given its own label's words; its
 * hidden, unnamed password box, a trap for browsers' autofill, is never seen, so never filled.
 */
export default {
  kind: "signup",
  id: "casa-romero-signup",
  name: "Casa Romero",
  startUrl: "https://www.casaromerotogo.com/account/create",
  allowedDomains: ["casaromerotogo.com"],
  category: "dining",
  async fill(ctx) {
    const form = 'form[action$="/account/create"]';
    await ctx.cdp.waitFor(`${form} input#confirm_pass`, 30_000);
    await ctx.cdp.evaluate(`(() => { const f = document.querySelector(${JSON.stringify(form)}); f.querySelector('[name="promo_method"]')?.setAttribute("aria-label", "Receive Promotions"); f.querySelector('[name="confirm_method"]')?.setAttribute("aria-label", "Confirmation Method"); f.querySelector('[name="last_name"]')?.setAttribute("aria-label", "Last name"); f.querySelector('[name="first_name"]')?.setAttribute("aria-label", "First name"); })()`);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^signup$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
