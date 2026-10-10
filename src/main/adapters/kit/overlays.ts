import type { AdapterContext } from "../types";

/** Attentive's "Sign Up via Text for Offers" popup: a frame over the whole page. */
const OFFER_POPUP = "iframe#attentive_creative";
// Not its small teaser bubble in a corner (Yankee Candle's, 186 by 60), which takes no focus.
const offerPopupShown = `(() => { const f = document.querySelector(${JSON.stringify(OFFER_POPUP)}); const r = f?.getBoundingClientRect(); return !!r && r.width > 50 && r.height > 120; })()`;

/**
 * Closes the text-offers popup some stores open a few seconds after the page loads (Crocs,
 * Skechers). It takes the keyboard focus, so typing would go into its own phone box; Escape
 * closes it, as it would for a person. Waits up to `timeoutMs` for it to appear. Returns whether
 * it showed.
 */
export async function closeOfferPopup(ctx: AdapterContext, timeoutMs = 10_000): Promise<boolean> {
  const { cdp } = ctx;
  const deadline = Date.now() + timeoutMs;
  while (!(await cdp.evaluate<boolean>(offerPopupShown))) {
    if (Date.now() > deadline) return false;
    await cdp.sleep(250);
  }
  // It ignores keys while it slides in.
  await cdp.sleep(2500);
  for (let attempt = 0; attempt < 4; attempt++) {
    // Escape only into the popup: pressed on the page it closes the page's own dialog, the form
    // in it (Yankee Candle's "Create an Account", once the popup had gone and its frame lost the focus).
    const focused = await cdp.evaluate<boolean>(`(() => { const f = document.querySelector(${JSON.stringify(OFFER_POPUP)}); f?.focus(); return !!f && document.activeElement === f; })()`);
    // One that won't take the focus doesn't hold the keyboard either: the form can be typed into.
    if (!focused) return true;
    await cdp.press("Escape");
    await cdp.sleep(1500);
    if (!(await cdp.evaluate<boolean>(offerPopupShown))) return true;
  }
  await ctx.handOff("A text-offers popup covers the form. Close it in the panel, then click Continue in the sidebar.");
  return true;
}
