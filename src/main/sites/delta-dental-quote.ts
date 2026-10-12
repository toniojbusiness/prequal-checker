import { fillQuote } from "../adapters/kit/quote";
import { choice, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import type { QuoteAdapter } from "../adapters/types";

/** Who the plan covers (just the user), and the earliest start date it lists. */
const QUESTIONS: SiteQuestion[] = [
  { id: "peopleCovered", ask: [/\b(number of )?people\b/i, /\bwho (is|will be) covered\b/i, /\bhow many\b/i], controls: ["select", "radio", "text"], answer: () => choice(/^(1|one|just me|me|myself|individual)\b/i) },
  { id: "coverageStart", ask: [/\b(coverage|plan) start\b/i, /\bcoverage to start\b/i, /\bstart date\b/i, /\beffective date\b/i], controls: ["select", "radio"], answer: () => choice({ test: (o) => /\d/.test(o) }) },
];

/**
 * Delta Dental individual plans, on its own shopping site: "Get a quote. Compare plans in your
 * area" with the ZIP, date of birth, how many people and the coverage start date; "Let's get
 * started" shows the plans and prices, where the run stops. Never "Enroll" or "Buy".
 */
export default {
  kind: "quote",
  id: "delta-dental-quote",
  name: "Delta Dental",
  startUrl: "https://www.deltadentalins.com/shopping/delta/get-a-quote?issuerCode=DELTA",
  allowedDomains: ["deltadentalins.com"],
  category: "dental",
  async fill(ctx) {
    await waitForBox(ctx, /zip/i);
    return fillQuote(ctx, { questions: QUESTIONS, submit: /^let.s get started$/i, next: /(?!)/ });
  },
} satisfies QuoteAdapter;
