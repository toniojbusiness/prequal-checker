import { fillQuote } from "../adapters/kit/quote";
import { waitForBox } from "../adapters/kit/signupSteps";
import type { QuoteAdapter } from "../adapters/types";

/**
 * ASPCA Pet Health Insurance, on its own site: "Start your quote" with dog or cat, the pet's
 * name and ZIP ("See Pricing" or "Go!"), then the pet's age, sex and breed and the email (the
 * profile's Pet fields), until its rates, where the run stops before "Checkout".
 */
export default {
  kind: "quote",
  id: "aspca-pet-quote",
  name: "ASPCA Pet Health Insurance",
  startUrl: "https://www.aspcapetinsurance.com/",
  allowedDomains: ["aspcapetinsurance.com"],
  category: "pets",
  async fill(ctx) {
    await waitForBox(ctx, /pet|name|zip/i);
    return fillQuote(ctx, { next: /^(see pricing|go!?|next|continue)$/i, submit: /^(see my rates|see (my )?prices?|get (my )?quote)$/i });
  },
} satisfies QuoteAdapter;
