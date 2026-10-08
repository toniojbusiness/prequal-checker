import type { Cdp } from "../cdp";
import { clickButton, fillSteps, scanPage } from "../adapters/stepFiller";
import type { PrequalAdapter } from "../adapters/types";

/** Barclays hosts the pre-qualification form in a same-origin iframe sized to its content. */
const FORM_FRAME = /^https:\/\/cards\.barclaycardus\.com\/credit-card\//;

/**
 * The cookie banner covers the form's buttons on short pages. Answers it with
 * "Reject all", the choice that shares the least, if it shows within a few seconds.
 */
async function rejectCookies(cdp: Cdp, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const button = (await scanPage(cdp)).buttons.find((b) => !b.disabled && /^reject all$/i.test(b.text));
    if (button) return cdp.click(`[data-pq-id="${button.pqId}"]`);
    await cdp.sleep(250);
  }
}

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
    await rejectCookies(ctx.cdp);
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
