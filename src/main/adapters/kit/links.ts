import { DEEP, type Cdp } from "../../cdp";

/**
 * Clicks the first visible link whose text matches, e.g. a sign-in page's "Join Now" that opens
 * the create-account form. clickButton() only sees buttons; these are plain <a> links.
 */
export async function clickLink(cdp: Cdp, text: RegExp, timeoutMs = 15_000): Promise<void> {
  const find = `(() => {
    ${DEEP}
    const re = new RegExp(${JSON.stringify(text.source)}, ${JSON.stringify(text.flags)});
    const link = deepAll("a[href]").find(a => a.getClientRects().length > 0 && re.test((a.innerText || "").trim().replace(/\\s+/g, " ")));
    if (!link) return null;
    link.dataset.pqLink ??= "l" + Math.random().toString(36).slice(2, 10);
    return link.dataset.pqLink;
  })()`;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const id = await cdp.evaluate<string | null>(find);
    if (id) return cdp.click(`[data-pq-link="${id}"]`);
    await cdp.sleep(300);
  }
  throw new Error(`Couldn't find the "${text.source}" link`);
}
