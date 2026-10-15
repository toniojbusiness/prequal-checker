import { clickButton, fillSteps } from "../../adapters/stepFiller";
import type { PrequalAdapter } from "../../adapters/types";
import { declineCookies } from "../../adapters/kit/cookieBanner";

/** Barclays hosts the pre-qualification form in a same-origin iframe sized to its content. */
const FORM_FRAME = /^https:\/\/cards\.barclaycardus\.com\/credit-card\//;

/**
 * Barclays' co-brand cards share one storefront pre-qualification, one page per card
 * (cards.barclaycardus.com/banking/credit-card/<brand>/bcus_storefront/prequal/<id>), each
 * reading "See if you pre-qualify in seconds with no impact to your credit score". It first offers
 * to prefill from the last 4 of the SSN and a text message; entering the details by hand instead
 * shows the whole form on one page, ending in Submit. `path` is the page's address after
 * /banking/credit-card/, its query included.
 */
export function barclaysPrequal(id: string, name: string, path: string): PrequalAdapter {
  return {
    id,
    name,
    startUrl: `https://cards.barclaycardus.com/banking/credit-card/${path}`,
    allowedDomains: ["barclaycardus.com"],
    softPullPhrases: ["no impact to your credit score"],
    async fill(ctx) {
      // The cookie banner covers the form's buttons on short pages.
      await declineCookies(ctx.cdp, { reject: /^reject all$/i, timeoutMs: 5000 });
      const form = { ...ctx, cdp: ctx.cdp.inFrame(FORM_FRAME) };
      await clickButton(form.cdp, /^enter info manually$/i);
      return fillSteps(form, {
        // One page, so there is never a button to advance with.
        next: /(?!)/,
        submit: /^submit$/i,
        maxSteps: 2,
      });
    },
  };
}
