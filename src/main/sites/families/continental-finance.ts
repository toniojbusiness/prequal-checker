import type { Cdp } from "../../cdp";
import { fillSteps, scanPage } from "../../adapters/stepFiller";
import type { AdapterContext } from "../../adapters/types";

/**
 * The cookie notice is a modal over the form ("By continuing to use our website or by closing
 * this notice, you acknowledge that you agree to our use of cookies"). Answers it with Decline,
 * the choice that shares the least, if it shows within a few seconds.
 */
async function declineCookies(cdp: Cdp, timeoutMs = 8000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const button = (await scanPage(cdp)).buttons.find((b) => !b.disabled && /^decline$/i.test(b.text));
    if (button) return cdp.click(`[data-pq-id="${button.pqId}"]`);
    await cdp.sleep(250);
  }
}

/**
 * Continental Finance markets several Mastercards (Surge, Reflex, Fit, Verve, ...) from one web
 * app, one site per card. A card's "prequal2" site (prequal2.yoursurgecard.com) is its
 * prequalification, one page: name, home address, email twice, SSN, total monthly income,
 * monthly housing and other expenses, mobile and secondary phone, date of birth, "Do you have a
 * checking/saving account or debit card?", "Would you like an additional card?", then "I
 * Authorize Pre-qualification. Checking to see if you pre-qualify for an offer won't impact your
 * credit score, ...", the Electronic Communications Disclosure box and a reCAPTCHA, ending at
 * "See My Card Offers", which the run never clicks. (Fit's card site links only its full
 * application, getafitcard.com, ending at "Verify and Submit".)
 */
export async function fillContinentalFinance(ctx: AdapterContext) {
  await declineCookies(ctx.cdp);
  // Declining redraws the page, which is blank for a moment: read the form once it is back.
  await ctx.cdp.waitUntil(`!!document.querySelector('input[name="FirstName"]')?.getClientRects().length`, 20_000, "the prequalification form");
  return fillSteps(ctx, {
    // One page, so there is never a button to advance with.
    next: /(?!)/,
    submit: /^see my (card )?offers?$/i,
    maxSteps: 2,
  });
}

/** Wording the form shows above its final button, before anything is filled. */
export const CONTINENTAL_FINANCE_SOFT_PULL = [
  "checking to see if you pre-qualify for an offer won't impact your credit score",
  "checking to see if you pre-qualify for an offer won’t impact your credit score",
];
