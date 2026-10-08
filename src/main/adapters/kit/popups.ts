import { DEEP, type Cdp } from "../../cdp";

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
