import { fillQuote } from "../adapters/kit/quote";
import { ageOn, text, type SiteQuestion } from "../adapters/questions";
import type { QuoteAdapter } from "../adapters/types";

/** "Age": from the date of birth. */
const QUESTIONS: SiteQuestion[] = [{ id: "age", ask: [/^\s*(your )?age\b/i, /\bhow old\b/i], controls: ["text", "select"], answer: (p) => (p.dateOfBirth ? text(String(ageOn(p.dateOfBirth, new Date()))) : null) }];

/**
 * Humana's individual dental plans, on its own site: the state and age, then "Get a quote" shows
 * its plans and prices, where the run stops. Never "Enroll" or "Apply".
 */
export default {
  kind: "quote",
  id: "humana-dental-quote",
  name: "Humana Dental",
  startUrl: "https://www.humana.com/dental-insurance",
  allowedDomains: ["humana.com"],
  category: "dental",
  async fill(ctx) {
    await ctx.cdp.waitUntil(`[...document.querySelectorAll("select, input")].some(el => el.getClientRects().length > 0)`, 30_000, "the quote box");
    return fillQuote(ctx, { questions: QUESTIONS, submit: /^get a quote$/i, next: /(?!)/ });
  },
} satisfies QuoteAdapter;
