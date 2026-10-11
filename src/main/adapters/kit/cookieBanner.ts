import type { Cdp } from "../../cdp";
import { clickButton, scanPage } from "../stepFiller";

/** A banner's own button for refusing every optional cookie. */
const REJECT = /^(reject all|deny non-essential|decline all|reject all cookies)$/i;
/** Banners without one (Carnival's offers only "AGREE") open their settings instead... */
const SETTINGS = /^(manage cookie settings|cookie settings|manage preferences)$/i;
/** ...whose optional categories start off, so confirming them as they are shares the least. */
const CONFIRM = /^(confirm my choices|save (my )?(choices|preferences|settings))$/i;

/**
 * How a site's cookie banner is answered. With nothing set, by the common wording above: its
 * reject button, else its settings and then their confirm button. Wording a site sets replaces
 * that: a banner given only `reject` is answered only with that button, one given `settings`
 * (and `confirm`, which defaults to the common wording) only through its settings.
 */
export interface CookieBanner {
  /** The button refusing every optional cookie, e.g. /^decline$/i. */
  reject?: RegExp;
  /** The button opening the banner's settings, for a banner without a reject button. */
  settings?: RegExp;
  /** The settings' button confirming the choices as they are. */
  confirm?: RegExp;
  /**
   * A OneTrust banner, answered through OneTrust's own element ids instead of its wording:
   * "Reject All" where it offers it, else every optional category switched off in its
   * preference center and saved.
   */
  oneTrust?: boolean;
  /**
   * An Osano banner (Seabourn's), answered through Osano's own class names: its "Manage
   * Preferences" drawer, with every optional category it starts switched on switched off, saved.
   */
  osano?: boolean;
  /** How long to wait for the banner, which may not show at all (an earlier visit answered it). */
  timeoutMs?: number;
}

/**
 * Answers a cookie banner that covers the form with the choice that shares the least, if one
 * shows within a few seconds; does nothing if it doesn't. Many banners are modal (Carnival's
 * brands' OneTrust banner): while one shows, the form behind it can't be reached.
 */
export async function declineCookies(cdp: Cdp, banner: CookieBanner = {}): Promise<void> {
  const { timeoutMs = 8000 } = banner;
  if (banner.oneTrust) return declineOneTrust(cdp, timeoutMs);
  if (banner.osano) return declineOsano(cdp, timeoutMs);
  const own = banner.reject || banner.settings;
  const reject = own ? banner.reject : REJECT;
  const settings = own ? banner.settings : SETTINGS;
  const confirm = banner.confirm ?? CONFIRM;
  const deadline = Date.now() + timeoutMs;
  let rejected = false;
  while (Date.now() < deadline) {
    // A OneTrust banner, whatever its wording: its preference center's save button can read
    // otherwise than CONFIRM (WeatherTech's, on a first visit), so it is answered through
    // OneTrust's own ids.
    if (!own && (await cdp.evaluate<boolean>(shown("#onetrust-banner-sdk")))) return declineOneTrust(cdp, Math.max(0, deadline - Date.now()));
    // And an Osano one through Osano's class names (Holland America's now), from as soon as it is
    // drawn: it fades in, still "hidden" to the eye while its buttons can already be found.
    if (!own && (await cdp.evaluate<boolean>(`!!document.querySelector(".osano-cm-dialog:not(.osano-cm-dialog--hidden) .osano-cm-manage")`))) {
      return declineOsano(cdp, Math.max(5000, deadline - Date.now()));
    }
    const buttons = (await scanPage(cdp)).buttons.filter((b) => !b.disabled);
    // Holland America's page carries the banner twice, one copy under the other: each is
    // answered in turn, the one on top first.
    let clicked = false;
    for (const button of reject ? buttons.filter((b) => reject.test(b.text)) : []) {
      try {
        await cdp.click(`[data-pq-id="${button.pqId}"]`, 2000);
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
    const open = settings && buttons.find((b) => settings.test(b.text));
    if (open) {
      await cdp.click(`[data-pq-id="${open.pqId}"]`);
      await cdp.sleep(500);
      // Untick any optional category that starts ticked (OneTrust's preference center).
      await cdp.evaluate(`document.querySelectorAll("#onetrust-pc-sdk input[type=checkbox]:checked:not(:disabled)").forEach(el => el.click())`);
      await clickButton(cdp, confirm);
      // The banner takes a moment to close; until then it may still cover the form.
      await cdp.sleep(1000);
      return;
    }
    await cdp.sleep(250);
  }
}

const shown = (selector: string) => `(el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden")(document.querySelector(${JSON.stringify(selector)}))`;

/** OneTrust's banner by its ids. Its modal banner (Victoria's Secret's) otherwise covers the whole form. */
async function declineOneTrust(cdp: Cdp, timeoutMs: number): Promise<void> {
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
    // A category folded shut keeps its switch out of sight (MGM's): its switch is switched off
    // as a click on it would.
    try {
      await cdp.click(label, 2000);
    } catch (err) {
      if (!(err instanceof Error && /off screen or covered|Timed out waiting|Nothing to click/.test(err.message))) throw err;
      await cdp.evaluate(`document.getElementById(${JSON.stringify(id)}).click()`);
    }
    if (await cdp.evaluate<boolean>(`document.getElementById(${JSON.stringify(id)}).checked`)) {
      throw new Error("Couldn't switch off a cookie category in the site's cookie settings");
    }
  }
  await cdp.click("#onetrust-pc-sdk .save-preference-btn-handler");
  await cdp.sleep(500);
}

/** Osano's banner by its class names. Its drawer starts with every category switched on. */
async function declineOsano(cdp: Cdp, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await cdp.evaluate<boolean>(shown(".osano-cm-dialog .osano-cm-manage")))) {
    if (Date.now() > deadline) return;
    await cdp.sleep(250);
  }
  await cdp.click(".osano-cm-dialog .osano-cm-manage");
  await cdp.waitFor(".osano-cm-save", 5000);
  // Each switch on, and not locked on (Essential), is an optional category: click its label,
  // which draws the switch.
  const on = await cdp.evaluate<string[]>(`[...document.querySelectorAll("input.osano-cm-toggle__input")]
    .filter(el => el.checked && !el.disabled)
    .map(el => { el.dataset.pqId ??= "pq" + Math.random().toString(36).slice(2, 10); (el.labels?.[0] ?? el).dataset.pqClick = el.dataset.pqId; return el.dataset.pqId; })`);
  for (const id of on) {
    await cdp.click(`[data-pq-click="${id}"]`);
    if (await cdp.evaluate<boolean>(`document.querySelector('[data-pq-id="${id}"]').checked`)) {
      throw new Error("Couldn't switch off a cookie category in the site's cookie settings");
    }
  }
  await cdp.click(".osano-cm-save");
  await cdp.sleep(500);
}
