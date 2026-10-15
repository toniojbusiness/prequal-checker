import { fillSteps } from "../../adapters/stepFiller";
import type { PrequalAdapter } from "../../adapters/types";

/**
 * Citi Retail Services' store and co-brand card pre-qualifications, on one application page
 * (citiretailservices.citibankonline.com/apply/<card>): the store's Credit Center links its
 * "See if you prequalify" check with the card's `siteId` and its prequal code `sc` (the page's own
 * `inline_tmx_buildoffer_combined_siteids` lists which cards have one); the same page with another
 * code is the full application, a hard pull, and shows none of the soft-pull wording below. The
 * flow: an intro page with Continue, four numbered steps with Continue, a review page, then terms
 * with "Check if I Pre-qualify" (the full application says "Submit application").
 */
export function citiRetailPrequal(id: string, name: string, card: string, siteId: string, sc: string): PrequalAdapter {
  return {
    id,
    name,
    startUrl: `https://citiretailservices.citibankonline.com/apply/${card}?app=UNSOL&siteId=${siteId}&sc=${sc}`,
    allowedDomains: ["citibankonline.com"],
    softPullPhrases: ["will not impact your credit score", "won't impact your credit score"],
    fill: (ctx) =>
      fillSteps(ctx, {
        // The review page moves on to the terms, which is not a submit.
        next: /^continue( to (the )?terms\b.*)?$/i,
        submit: /check if i(['’]m)? pre-?qualif|see if i pre-?qualif|submit/i,
        maxSteps: 10, // intro, 4 steps, review, terms
      }),
  };
}
