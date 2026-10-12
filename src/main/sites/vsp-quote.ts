import { fillQuote } from "../adapters/kit/quote";
import { choice, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import type { QuoteAdapter } from "../adapters/types";

/** "Coverage for": just the user. */
const QUESTIONS: SiteQuestion[] = [{ id: "coverageFor", ask: [/\bcoverage for\b/i, /\bwho (is|will be) covered\b/i], controls: ["select", "radio"], answer: () => choice(/^one person|^just me|^individual/i) }];

/**
 * VSP Individual Vision Plans, on its own site: the ZIP, who the coverage is for (One Person) and
 * an optional email; "Continue" shows the plans and prices, where the run stops. Never "Enroll"
 * or checkout.
 */
export default {
  kind: "quote",
  id: "vsp-quote",
  name: "VSP Individual Vision Plans",
  startUrl: "https://www.vspdirect.com/welcome-browse-plans",
  allowedDomains: ["vspdirect.com"],
  category: "vision",
  async fill(ctx) {
    await waitForBox(ctx, /zip/i);
    return fillQuote(ctx, { questions: QUESTIONS, submit: /^continue$/i, next: /(?!)/ });
  },
} satisfies QuoteAdapter;
