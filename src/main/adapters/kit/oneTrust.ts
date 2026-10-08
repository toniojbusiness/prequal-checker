import type { Cdp } from "../../cdp";

const shown = (selector: string) => `(el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden")(document.querySelector(${JSON.stringify(selector)}))`;

/**
 * Answers a OneTrust cookie banner with the choice that shares the least, if one shows within a
 * few seconds: "Reject All" where the banner offers it, else every optional category switched
 * off in its preference center and saved. Its modal banner (Victoria's Secret's) otherwise
 * covers the whole form.
 */
export async function rejectOneTrust(cdp: Cdp, timeoutMs = 8000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await cdp.evaluate<boolean>(shown("#onetrust-banner-sdk")))) {
    if (Date.now() > deadline) return;
    await cdp.sleep(250);
  }
  if (await cdp.evaluate<boolean>(shown("#onetrust-reject-all-handler"))) {
    await cdp.click("#onetrust-reject-all-handler");
    return;
  }
  await cdp.click("#onetrust-pc-btn-handler");
  await cdp.waitFor("#onetrust-pc-sdk .save-preference-btn-handler", 5000);
  // Each switch on is an optional category (required ones show no switch): click its label.
  const on = await cdp.evaluate<string[]>(`[...document.querySelectorAll("#onetrust-pc-sdk input[type=checkbox].category-switch-handler")]
    .filter(el => el.checked && !el.disabled).map(el => el.id)`);
  for (const id of on) {
    const label = `#onetrust-pc-sdk label[for="${id}"]`;
    await cdp.click(label);
    if (await cdp.evaluate<boolean>(`document.getElementById(${JSON.stringify(id)}).checked`)) {
      throw new Error("Couldn't switch off a cookie category in the site's cookie settings");
    }
  }
  await cdp.click("#onetrust-pc-sdk .save-preference-btn-handler");
  await cdp.sleep(500);
}
