import type { Cdp } from "../cdp";
import { fillSteps } from "../adapters/stepFiller";
import type { PrequalAdapter } from "../adapters/types";

/**
 * The street box turns into Google's address lookup only once Google's script has loaded, a
 * few seconds after the form shows. Waits for that, so the street is always picked from the
 * lookup rather than typed into a plain box on some runs; types it plainly if it never comes.
 */
async function lookupReady(cdp: Cdp, timeoutMs = 10_000): Promise<void> {
  try {
    await cdp.waitUntil(`document.querySelector("input.pac-target-input")`, timeoutMs, "the address lookup");
  } catch (err) {
    if (!(err instanceof Error && err.message.startsWith("Timed out"))) throw err;
  }
}

// Truist's "Check for offers" ("See if you're pre-qualified for a Truist credit card. Check
// now-without impacting your credit"), linked from truist.com/credit-cards. The link opens
// dcfo.digitalcommerce.truist.com/product/prequal-form ("Once you complete the form, we'll run a
// soft pull of your credit--with no impact to your credit score"), on its "I'm not a client"
// tab; "I'm a client" signs in to Truist instead, so the run stays off it. One page: name and
// suffix, street (a Google lookup), apt, city, State dropdown (only the 17 states and DC that
// Truist serves), ZIP, date of birth and SSN, then "I agree to check for available offers
// without impacting my credit score", which authorizes the soft pull and is left to the user.
// Its submit button says only "Continue", so the run never clicks a Continue here: there is no
// step after it.
export default {
  id: "truist",
  name: "Truist",
  startUrl: "https://creditcard.digitalcommerce.truist.com/product/dcfo",
  allowedDomains: ["truist.com"],
  softPullPhrases: ["with no impact to your credit score", "without impacting my credit score"],
  async fill(ctx) {
    await lookupReady(ctx.cdp);
    return fillSteps(ctx, {
      // One page, so there is never a button to advance with.
      next: /(?!)/,
      // The form's own submit, which reads "Continue" and runs the soft pull.
      submit: /^continue$/i,
      maxSteps: 2,
    });
  },
} satisfies PrequalAdapter;
