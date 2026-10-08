import { DEEP, type Cdp } from "../../cdp";
import { clickButton, scanPage } from "../stepFiller";
import type { AdapterContext } from "../types";

/**
 * Clicks the first visible link whose text matches, e.g. a sign-in page's "Create an account":
 * clickButton() reads buttons only, and many sites make that a plain link.
 */
export async function followLink(cdp: Cdp, text: RegExp, timeoutMs = 15_000): Promise<void> {
  const find = `(() => {
    ${DEEP}
    const re = new RegExp(${JSON.stringify(text.source)}, ${JSON.stringify(text.flags)});
    const a = deepAll("a[href]").find(a => a.getClientRects().length > 0 && re.test((a.innerText || a.getAttribute("aria-label") || "").trim().replace(/\\s+/g, " ")));
    return a ? (a.dataset.pqId ??= "pq" + Math.random().toString(36).slice(2, 10)) : null;
  })()`;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const id = await cdp.evaluate<string | null>(find);
    if (id) return cdp.click(`[data-pq-id="${id}"]`);
    await cdp.sleep(300);
  }
  throw new Error(`Couldn't find the "${text.source}" link`);
}

/**
 * Answers an email-first page shared by sign-in and sign-up: types the profile's email into the
 * box `box` matches (by label, name, id or autocomplete) and clicks `button` once. For sites
 * whose next page can't be told apart from a create step by its buttons alone (The Home
 * Depot's), where fillSteps' `next` would be too broad.
 */
export async function submitEmailStep(ctx: AdapterContext, box: RegExp, button: RegExp, timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const field = (await scanPage(ctx.cdp)).fields.find((f) => f.control === "text" && box.test(f.haystack));
    if (field) {
      await ctx.cdp.fill(`[data-pq-id="${field.pqId}"]`, ctx.profile.email, { keyByKey: true });
      break;
    }
    if (Date.now() > deadline) throw new Error("Couldn't find the email box");
    await ctx.cdp.sleep(500);
  }
  // Sites check the address as it is typed before they enable or accept the button.
  await ctx.cdp.sleep(1500);
  await clickButton(ctx.cdp, button);
}
