import { fillSteps } from "../adapters/stepFiller";
import type { PrequalAdapter } from "../adapters/types";

// Discover is part of Capital One and runs the same preapproval platform, laid out
// as one long page that reveals more questions with each "Continue".
export default {
  id: "discover",
  name: "Discover",
  startUrl: "https://cards.discover.com/apply/credit-cards/discover/preapprove/",
  allowedDomains: ["discover.com", "capitalone.com"],
  softPullPhrases: ["no harm to your credit score", "won't impact your credit score", "will not impact your credit score"],
  fill: (ctx) =>
    fillSteps(ctx, {
      next: /^(next|continue)$/i,
      skip: /^skip question$/i,
      submit: /check my eligibility|see my offers|submit/i,
      maxSteps: 16,
    }),
} satisfies PrequalAdapter;
