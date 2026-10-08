import type { Cdp } from "../../cdp";
import type { AdapterContext } from "../types";
import { clickButton, scanPage } from "../stepFiller";

/**
 * Answers a cookie banner that covers the sign-up form with the choice that shares the least:
 * waits a few seconds for the banner's first button (`steps[0]`), then clicks each button of
 * `steps` in turn, e.g. "Manage cookies" and then "Confirm my choices" with only the required
 * cookies on. Does nothing if the banner doesn't show, as when an earlier visit answered it.
 */
export async function declineCookies(cdp: Cdp, steps: RegExp[], timeoutMs = 8000): Promise<void> {
  const [first, ...rest] = steps;
  if (!first) return;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const button = (await scanPage(cdp)).buttons.find((b) => !b.disabled && first.test(b.text));
    if (button) {
      await cdp.click(`[data-pq-id="${button.pqId}"]`);
      break;
    }
    if (Date.now() > deadline) return;
    await cdp.sleep(250);
  }
  for (const step of rest) await clickButton(cdp, step);
  // The banner takes a moment to close; until then it may still cover the form.
  await cdp.sleep(1000);
}

/** Attentive's "Sign Up via Text for Offers" popup: a frame over the whole page. */
const OFFER_POPUP = "iframe#attentive_creative";
const offerPopupShown = `(() => { const f = document.querySelector(${JSON.stringify(OFFER_POPUP)}); return !!f && f.getBoundingClientRect().width > 50; })()`;

/**
 * Closes the text-offers popup some stores open a few seconds after the page loads (Crocs,
 * Skechers). It takes the keyboard focus, so typing would go into its own phone box; Escape
 * closes it, as it would for a person. Waits up to `timeoutMs` for it to appear.
 */
export async function closeOfferPopup(ctx: AdapterContext, timeoutMs = 10_000): Promise<void> {
  const { cdp } = ctx;
  const deadline = Date.now() + timeoutMs;
  while (!(await cdp.evaluate<boolean>(offerPopupShown))) {
    if (Date.now() > deadline) return;
    await cdp.sleep(250);
  }
  // It ignores keys while it slides in.
  await cdp.sleep(2500);
  for (let attempt = 0; attempt < 4; attempt++) {
    await cdp.evaluate(`document.querySelector(${JSON.stringify(OFFER_POPUP)})?.focus()`);
    await cdp.press("Escape");
    await cdp.sleep(1500);
    if (!(await cdp.evaluate<boolean>(offerPopupShown))) return;
  }
  await ctx.handOff("A text-offers popup covers the form. Close it in the panel, then click Continue in the sidebar.");
}
