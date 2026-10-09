import { clickButton, scanPage } from "../stepFiller";
import type { AdapterContext } from "../types";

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

/**
 * Waits for a box on screen whose name, id, label or aria-label `pattern` matches (/\bfirst/ for
 * the first-name box), for sites whose form shows a moment after the page: by its wording, not
 * an attribute the site renames (JetBlue's "fname", HP's "firstName").
 */
export async function waitForBox(ctx: AdapterContext, pattern: RegExp, timeoutMs = 30_000, what = "the form"): Promise<void> {
  const re = `new RegExp(${JSON.stringify(pattern.source)}, ${JSON.stringify(pattern.flags)})`;
  await ctx.cdp.waitUntil(`[...document.querySelectorAll("input")].some(el => el.getClientRects().length > 0 && ${re}.test([el.name, el.id, el.getAttribute("aria-label"), el.labels?.[0]?.innerText].join(" ")))`, timeoutMs, what);
}
