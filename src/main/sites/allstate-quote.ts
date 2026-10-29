import { fillQuote } from "../adapters/kit/quote";
import { choice, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import type { QuoteAdapter } from "../adapters/types";

/** "Is this your current address?": yes, the profile's address is where you live. */
const QUESTIONS: SiteQuestion[] = [{ id: "currentAddress", ask: [/\bis this your current address\b/i], controls: ["radio"], answer: () => choice(/^yes$/i) }];

/**
 * Allstate, on its shopping site: its quote for renters insurance (`product=Re`) for a profile that
 * rents, homeowners (`product=Ho`) for one that owns (never auto, as the profile has no vehicle),
 * opens on "About you" (the name, birth date and the address to insure), whose "get started" shows
 * the prices (Basic, Balanced and Enhanced a month), where the run stops. Never "finalize and buy".
 */
export default {
  kind: "quote",
  id: "allstate-quote",
  name: "Allstate Home or Renters",
  startUrl: "https://purchase.allstate.com/shopandbuy/?product=Re",
  allowedDomains: ["allstate.com"],
  category: "services",
  async fill(ctx) {
    if (ctx.profile.housingStatus === "own") await ctx.cdp.goto("https://purchase.allstate.com/shopandbuy/?product=Ho");
    await waitForBox(ctx, /first|given/i);
    return fillQuote(ctx, {
      questions: QUESTIONS,
      next: /^(next|continue|save and continue)$/i,
      submit: /^get started$/i,
      // Its price page: the plans a month, then "finalize and buy".
      resultsPage: /\$\s?\d+\s*\/\s*mo\b[\s\S]{0,3000}\bfinalize and buy\b/i,
    });
  },
} satisfies QuoteAdapter;
