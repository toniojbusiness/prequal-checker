import { fillQuote } from "../adapters/kit/quote";
import type { QuoteAdapter } from "../adapters/types";

/**
 * LawnStarter (lawn care in Las Vegas among other cities), on its own site: the street address
 * ("SEE MY PRICE"), then the property steps, until the price, where the run stops. It asks for no
 * card until a booking, which the run never makes.
 */
export default {
  kind: "quote",
  id: "lawnstarter-quote",
  name: "LawnStarter",
  startUrl: "https://www.lawnstarter.com/",
  allowedDomains: ["lawnstarter.com"],
  category: "services",
  async fill(ctx) {
    await ctx.cdp.waitUntil(`[...document.querySelectorAll("input")].some(el => el.getClientRects().length > 0 && /address/i.test([el.name, el.id, el.placeholder, el.getAttribute("aria-label")].join(" ")))`, 30_000, "the address box");
    return fillQuote(ctx, { next: /^(see my price|next|continue)$/i });
  },
} satisfies QuoteAdapter;
