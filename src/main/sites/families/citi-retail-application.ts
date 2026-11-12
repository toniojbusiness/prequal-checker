import { fillApplication } from "../../adapters/kit/application";
import type { HardPullAdapter } from "../../adapters/types";

/**
 * Citi Retail Services' store and co-brand card applications, on the application page their
 * pre-qualifications use (citi-retail.ts: citiretailservices.citibankonline.com/apply/<card>), with
 * the card's `siteId` and the source code `sc` of its full application, a hard pull (the page's own
 * `sourceCode` default; its prequal codes are in `inline_tmx_buildoffer_combined_siteids`). The
 * flow: an intro page with "Get Started", numbered steps with Continue, a review page, then the
 * terms with "Submit application". Filled up to the step that may send it, for the user to review and
 * submit; never submitted by the app.
 */
export function citiRetailApplication(id: string, name: string, card: string, siteId: string, sc: string): HardPullAdapter {
  return {
    kind: "hardpull",
    id,
    name,
    startUrl: `https://citiretailservices.citibankonline.com/apply/${card}?app=UNSOL&siteId=${siteId}&sc=${sc}`,
    allowedDomains: ["citibankonline.com"],
    // The review page moves on to the terms: "Continue to terms" is a Next, never the submit.
    fill: (ctx) => fillApplication(ctx, { next: /^(get started|continue( to (the )?terms\b.*)?)$/i, maxSteps: 10 }),
  };
}
