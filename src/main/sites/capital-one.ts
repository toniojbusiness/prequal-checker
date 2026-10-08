import { fillSteps } from "../adapters/stepFiller";
import type { PrequalAdapter } from "../adapters/types";

export default {
  id: "capital-one",
  name: "Capital One",
  startUrl: "https://www.capitalone.com/credit-cards/preapprove/",
  allowedDomains: ["capitalone.com"],
  softPullPhrases: ["no harm to your credit score", "won't impact your credit score", "will not impact your credit score"],
  fill: (ctx) =>
    fillSteps(ctx, {
      next: /^next$/i,
      // The first step is an optional "what's most important to you?" question.
      skip: /^skip question$/i,
      submit: /check my eligibility|see my offers|submit/i,
      maxSteps: 16, // 8 numbered steps, some revealing extra questions as they are answered
    }),
} satisfies PrequalAdapter;
