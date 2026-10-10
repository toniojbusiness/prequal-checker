import { DEEP, type Cdp } from "../../cdp";
import { clickPastCovers } from "../stepFiller";

/**
 * Clicks the first visible link whose text, aria-label or title matches, e.g. a sign-in page's
 * "Create an account" or "Join Now" that opens the create-account form: clickButton() reads
 * buttons only, and many sites make that a plain link. Any <a> counts, with or without an
 * address: Norwegian Cruise Line's account menu is links run by its scripts.
 */
export async function clickLink(cdp: Cdp, text: RegExp, timeoutMs = 15_000): Promise<void> {
  const find = `(() => {
    ${DEEP}
    const re = new RegExp(${JSON.stringify(text.source)}, ${JSON.stringify(text.flags)});
    const said = a => [(a.innerText || "").trim().replace(/\\s+/g, " "), (a.getAttribute("aria-label") || "").trim(), (a.title || "").trim()];
    const a = deepAll("a").find(a => a.getClientRects().length > 0 && said(a).some(t => t && re.test(t)));
    return a ? (a.dataset.pqId ??= "pq" + Math.random().toString(36).slice(2, 10)) : null;
  })()`;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const id = await cdp.evaluate<string | null>(find);
    if (id) {
      try {
        await clickPastCovers(cdp, `[data-pq-id="${id}"]`, 2000);
        return;
      } catch (err) {
        // The page drew the link anew as it was about to be clicked (Norwegian Cruise Line's menu,
        // as its page finishes loading): found again and clicked, while there is time.
        if (!(err instanceof Error && /^(Nothing to click for|Timed out waiting for "\[data-pq-id)/.test(err.message)) || Date.now() > deadline) throw err;
      }
    }
    await cdp.sleep(300);
  }
  throw new Error(`Couldn't find the "${text.source}" link`);
}
