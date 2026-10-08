import type { Cdp } from "../../cdp";
import { clickButton, scanPage } from "../stepFiller";

/** A banner's own button for refusing every optional cookie. */
const REJECT = /^(reject all|deny non-essential|decline all|reject all cookies)$/i;
/** Banners without one (Carnival's offers only "AGREE") open their settings instead... */
const SETTINGS = /^(manage cookie settings|cookie settings|manage preferences)$/i;
/** ...whose optional categories start off, so confirming them as they are shares the least. */
const CONFIRM = /^(confirm my choices|save (my )?(choices|preferences|settings))$/i;

/**
 * Answers a cookie banner with the choice that shares the least, if one shows within a few
 * seconds. Carnival's brands use OneTrust, whose banner is marked as a modal dialog, so while
 * it shows the form behind it can't be reached.
 */
export async function rejectCookies(cdp: Cdp, timeoutMs = 8000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let rejected = false;
  while (Date.now() < deadline) {
    const buttons = (await scanPage(cdp)).buttons.filter((b) => !b.disabled);
    // Holland America's page carries the banner twice, one copy under the other: each is
    // answered in turn, the one on top first.
    let clicked = false;
    for (const reject of buttons.filter((b) => REJECT.test(b.text))) {
      try {
        await cdp.click(`[data-pq-id="${reject.pqId}"]`, 2000);
        clicked = true;
        break;
      } catch (err) {
        if (!(err instanceof Error && /off screen or covered/.test(err.message))) throw err;
      }
    }
    if (clicked) {
      rejected = true;
      await cdp.sleep(500);
      continue;
    }
    if (rejected) return;
    const settings = buttons.find((b) => SETTINGS.test(b.text));
    if (settings) {
      await cdp.click(`[data-pq-id="${settings.pqId}"]`);
      await cdp.sleep(500);
      // Untick any optional category that starts ticked (OneTrust's preference center).
      await cdp.evaluate(`document.querySelectorAll("#onetrust-pc-sdk input[type=checkbox]:checked:not(:disabled)").forEach(el => el.click())`);
      return clickButton(cdp, CONFIRM, 5000);
    }
    await cdp.sleep(250);
  }
}
