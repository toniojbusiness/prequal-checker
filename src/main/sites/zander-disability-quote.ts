import { fillQuote } from "../adapters/kit/quote";
import { choice, leave, type SiteQuestion } from "../adapters/questions";
import type { QuoteAdapter } from "../adapters/types";

/**
 * Its employment questions: the occupation class (Professional, which the site picks first) is
 * left as it is, a government employee is "no", and self-employed follows the profile.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "occupationClass", ask: [/\boccupation\b/i], controls: ["radio"], answer: () => leave() },
  { id: "governmentEmployee", ask: [/\bgovernment employee\b/i], controls: ["radio"], answer: () => choice(/^no$/i) },
  { id: "selfEmployed", ask: [/\bself.?employed\b/i], controls: ["radio"], answer: (p) => choice(p.employmentStatus === "self-employed" ? /^yes$/i : /^no$/i) },
];

/**
 * Zander Insurance's instant disability insurance quote, on its own Next.js site: one form asks
 * the birth date, gender, name, ZIP, city, state, phone and email, then the occupation class,
 * government employment, self-employment and tobacco use; "View Quote" shows the prices, where the
 * run stops. Never "Apply".
 */
export default {
  kind: "quote",
  id: "zander-disability-quote",
  name: "Zander Insurance Disability",
  startUrl: "https://www.zanderins.com/disability-insurance/quotes",
  allowedDomains: ["zanderins.com"],
  category: "services",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="email"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillQuote(ctx, { next: /(?!)/, submit: /^view (my )?quotes?$/i, questions: QUESTIONS, maxSteps: 3 });
  },
} satisfies QuoteAdapter;
