import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { PrequalAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";

/** Barclays hosts the pre-qualification form in a same-origin iframe sized to its content. */
const FORM_FRAME = /^https:\/\/cards\.barclaycardus\.com\/credit-card\//;

// The Carnival card is issued by Barclays. Its pre-qualification first offers to
// prefill from the last 4 of the SSN and a text message; entering the details by
// hand instead shows the whole form on one page, ending in Submit.
export default {
  id: "carnival",
  name: "Carnival",
  startUrl: "https://cards.barclaycardus.com/banking/credit-card/carnival-cruise-line/bcus_storefront/prequal/8fb0fb44-0111-4593-a742-dd841e7c52e9?referrerid=BCSCDPQ",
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
} satisfies PrequalAdapter;
