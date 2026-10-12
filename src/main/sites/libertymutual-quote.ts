import { fillQuote, HOME_OR_RENTERS } from "../adapters/kit/quote";
import { waitForBox } from "../adapters/kit/signupSteps";
import type { QuoteAdapter } from "../adapters/types";

/**
 * Liberty Mutual, on its own site: its quote page asks the product (renters insurance for a profile
 * that rents, homeowners for one that owns (never auto: the captain has no vehicle)) and the ZIP
 * ("Get my price"), then a page per question (the profile's Home fields), until the price, where
 * the run stops. Never a purchase or bind.
 */
export default {
  kind: "quote",
  id: "libertymutual-quote",
  name: "Liberty Mutual Home or Renters",
  startUrl: "https://www.libertymutual.com/get-a-quote",
  allowedDomains: ["libertymutual.com"],
  category: "services",
  async fill(ctx) {
    await waitForBox(ctx, /zip/i);
    return fillQuote(ctx, { questions: [HOME_OR_RENTERS] });
  },
} satisfies QuoteAdapter;
