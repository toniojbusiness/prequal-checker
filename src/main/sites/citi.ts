import { fillSteps } from "../adapters/stepFiller";
import type { PrequalAdapter } from "../adapters/types";

// Citi's own pre-qualification for its credit cards, linked as "See if You're Pre-qualified"
// from the card pages on citi.com. It asks for name, email, the last 4 of the SSN and the
// home address on one page, under an authorization to pull a credit report that "will not
// affect my credit score", and ends at "See offers".
export default {
  id: "citi",
  name: "Citi",
  startUrl: "https://online.citi.com/US/nga/cards/pre-qualify",
  allowedDomains: ["citi.com"],
  softPullPhrases: ["with no impact to your credit score", "this will not affect your credit score"],
  fill: (ctx) =>
    fillSteps(ctx, {
      // One page, so there is never a button to advance with.
      next: /(?!)/,
      // Anchored: the site menu also shows "See If You're Pre-Qualified".
      submit: /^see (my )?offers$/i,
      maxSteps: 2,
    }),
} satisfies PrequalAdapter;
