import { fillQuote } from "../adapters/kit/quote";
import { choice, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import type { QuoteAdapter } from "../adapters/types";

/** Coverage for: the user alone. */
const QUESTIONS: SiteQuestion[] = [{ id: "coverageFor", ask: [/\bcoverage\b/i, /\bwho\b.*\bcover/i], controls: ["select", "radio"], answer: () => choice(/^(individual|just me|me|myself|one person)\b/i) }];

/**
 * Spirit Dental plans, on its own site: "Protect your smile" with the coverage (Individual) and
 * the ZIP; "Find my plan" shows the plans and prices, where the run stops. Never "Apply" or "Buy".
 */
export default {
  kind: "quote",
  id: "spirit-dental-quote",
  name: "Spirit Dental",
  startUrl: "https://spiritdental.com/get-a-quote",
  allowedDomains: ["spiritdental.com"],
  category: "dental",
  async fill(ctx) {
    await waitForBox(ctx, /zip/i);
    return fillQuote(ctx, { questions: QUESTIONS, submit: /^find my plan$/i, next: /(?!)/ });
  },
} satisfies QuoteAdapter;
