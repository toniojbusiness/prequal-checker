import { fillSteps } from "./stepFiller";
import type { Adapter } from "./types";

export const capitalOne: Adapter = {
  id: "capital-one",
  name: "Capital One",
  startUrl: "https://www.capitalone.com/credit-cards/preapprove/",
  allowedDomains: ["capitalone.com"],
  softPullPhrases: ["no harm to your credit score", "won't impact your credit score", "will not impact your credit score"],
  fill: (ctx) =>
    fillSteps(ctx, {
      next: /^(next|continue)$/i,
      // The first step is an optional "what's most important to you?" question.
      skip: /^skip question$/i,
      finalStep: /by (clicking|selecting|submitting|continuing)|you (authorize|agree to|consent)|i (authorize|agree|consent)/i,
      maxSteps: 10, // the form shows "N of 8"
    }),
};
