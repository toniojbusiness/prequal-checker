import { DEEP, type Cdp } from "../../cdp";
import { clickButton } from "../stepFiller";
import type { AdapterContext } from "../types";

/**
 * Clicks the first element matching `selector` that shows within `timeoutMs` and takes a click,
 * for cookie banners and pop-ups that may or may not appear and can cover the form. A pop-up
 * can carry several copies of its close button, some of them covered. Returns whether one was
 * clicked.
 */
export async function clickIfShown(cdp: Cdp, selector: string, timeoutMs = 5000): Promise<boolean> {
  const count = `(() => { ${DEEP} return deepAll(${JSON.stringify(selector)}).filter(el => el.getClientRects().length > 0).length; })()`;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const shown = await cdp.evaluate<number>(count);
    for (let i = 0; i < shown; i++) {
      try {
        await cdp.clickNth(selector, i, 1000);
        return true;
      } catch {
        // Covered or gone: try the next copy.
      }
    }
    await cdp.sleep(250);
  }
  return false;
}

/**
 * Clicks the first button whose text matches if one shows within `timeoutMs` and takes a click,
 * for a notice or offer that may or may not appear (KAYAK's "I understand" privacy notice, Crate &
 * Barrel's "Maybe Later"): clickButton() without the failure when none shows. Returns whether one
 * was clicked.
 */
export async function clickButtonIfShown(cdp: Cdp, text: RegExp, timeoutMs = 5000): Promise<boolean> {
  try {
    await clickButton(cdp, text, timeoutMs);
    return true;
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    return false;
  }
}

/**
 * The close button of a Klaviyo sign-up pop-up (Morphe's "20% off your first order", Paula's
 * Choice's "Unlock Your Greatest Skin"). Never a site's own dialog's "Close dialog", outside
 * Klaviyo's markup.
 */
const KLAVIYO_CLOSE = 'button.klaviyo-close-form, .needsclick button[aria-label="Close dialog"]';

/**
 * Closes a Klaviyo email-offer pop-up if one shows within `timeoutMs`. The pop-up covers the form
 * and has an email box of its own. It is found by its markup, so this works whatever the scan
 * is kept to: a scan kept to the site's form (StepRules.form) never holds the pop-up's buttons.
 * Returns whether one was closed.
 */
export async function closeKlaviyoPopup(ctx: AdapterContext, timeoutMs = 1000): Promise<boolean> {
  const closed = await clickIfShown(ctx.cdp, KLAVIYO_CLOSE, timeoutMs);
  if (closed) ctx.log("Closed an email-offer pop-up");
  return closed;
}
