import { fillQuote } from "../adapters/kit/quote";
import { choice, type SiteQuestion } from "../adapters/questions";
import type { QuoteAdapter } from "../adapters/types";

/**
 * Its lists: a coverage amount ($250,000, a middle one), nicotine use ("Never" or "Current User";
 * its label is spelled "Tobocco") and height as one list of feet and inches (5' 10").
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "coverageAmount", ask: [/\bcoverage amount\b/i], controls: ["select"], answer: () => choice(/^\$250,000$/) },
  {
    id: "tobaccoUse",
    ask: [/\btob+[oa]c+o\b/i, /\bnicotine\b/i],
    controls: ["select"],
    answer: (p) => (p.tobaccoUse === "yes" ? choice(/^current user$/i) : p.tobaccoUse === "no" ? choice(/^never$/i) : null),
  },
  {
    id: "height",
    ask: [/^height$/i],
    controls: ["select"],
    answer: (p) => (p.heightFeet === null || p.heightInches === null ? null : choice(new RegExp(`^${p.heightFeet}' ${p.heightInches}"$`))),
  },
];

/**
 * Corebridge Direct (formerly AIG Direct) term life insurance quote, on its own site: one form
 * (`#leadForm`) asks the coverage amount, nicotine use, birth date, gender, height, weight, ZIP,
 * name, a phone and the email; "Get Your Free Quote" sends it for the quote, where the run stops.
 * The secondary phone is optional and left empty. Nothing is bought or applied for.
 */
export default {
  kind: "quote",
  id: "corebridge-life-quote",
  name: "Corebridge Direct Term Life",
  startUrl: "https://www.corebridgedirect.com/request-a-quote",
  allowedDomains: ["corebridgedirect.com"],
  category: "services",
  async fill(ctx) {
    const form = "form#leadForm";
    await ctx.cdp.waitFor(`${form} #EmailAddress`, 30_000);
    // One page, so there is never a button to advance with.
    return fillQuote(ctx, { next: /(?!)/, submit: /get your free quote$/i, form, questions: QUESTIONS, maxSteps: 3 });
  },
} satisfies QuoteAdapter;
