import { fillSteps, type StepRules } from "../../adapters/stepFiller";
import type { PrequalAdapter } from "../../adapters/types";
import { followLink } from "../../adapters/kit/links";

/** The page's own soft-pull wording, where filling starts and on its terms. */
const SOFT_PULL_PHRASES = ["will not impact your credit score", "won't impact your credit score"];

/** How the pre-qualification is filled: an intro page, four numbered steps, a review page, then the terms. */
const RULES: StepRules = {
  // The review page moves on to the terms, which is not a submit.
  next: /^continue( to (the )?terms\b.*)?$/i,
  submit: /check if i(['’]m)? pre-?qualif|see if i pre-?qualif|submit/i,
  maxSteps: 10, // intro, 4 steps, review, terms
};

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
    softPullPhrases: SOFT_PULL_PHRASES,
    fill: (ctx) => fillSteps(ctx, RULES),
  };
}

/**
 * The same pre-qualification for a store whose own page builds the link to it, its codes
 * included (Macy's "Check if I prequalify"): the run opens the store's `page`, on `storeDomain`,
 * and opens the address of its link reading `link`, the pre-qualification on Citi's page, in the
 * panel. Never the page's "Apply" link, which is the full application. `phrases` is the store
 * page's own soft-pull wording beside that link, where the run starts.
 */
export function citiRetailPrequalFrom(id: string, name: string, page: string, storeDomain: string, link: RegExp, phrases: string[]): PrequalAdapter {
  return {
    id,
    name,
    startUrl: page,
    allowedDomains: [storeDomain, "citibankonline.com"],
    softPullPhrases: [...phrases, ...SOFT_PULL_PHRASES],
    async fill(ctx) {
      await followLink(ctx.cdp, link, /(^|\.)citibankonline\.com$/);
      return fillSteps(ctx, RULES);
    },
  };
}
