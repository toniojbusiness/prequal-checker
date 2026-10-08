import { fillSteps } from "../adapters/stepFiller";
import type { PrequalAdapter } from "../adapters/types";

// The Home Depot Consumer Credit Card is issued by Citi. The store's Credit Center links its
// "See if you prequalify" check here (sc=30065); the same page with sc=30005 is the full
// application, a hard pull, and shows none of the soft-pull wording below.
// The flow: an intro page with Continue, four numbered steps with Continue, a review page,
// then terms with "Check if I prequalify" (the full application says "Submit application").
export default {
  id: "home-depot",
  name: "The Home Depot",
  startUrl: "https://citiretailservices.citibankonline.com/apply/home-depot-credit-card?app=UNSOL&siteId=PLCN_HOMEDEPOT&sc=30065",
  allowedDomains: ["citibankonline.com"],
  softPullPhrases: ["will not impact your credit score", "won't impact your credit score"],
  fill: (ctx) =>
    fillSteps(ctx, {
      // The review page moves on to the terms, which is not a submit.
      next: /^continue( to (the )?terms\b.*)?$/i,
      submit: /check if i(['’]m)? pre-?qualif|see if i pre-?qualif|submit/i,
      maxSteps: 10, // intro, 4 steps, review, terms
    }),
} satisfies PrequalAdapter;
