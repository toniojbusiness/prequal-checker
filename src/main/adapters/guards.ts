import { DEEP, type Cdp } from "../cdp";
import type { Adapter, AdapterContext } from "./types";

/** Waits for the soft-pull disclosure; sites often render their content a moment after loading. */
export async function requireSoftPullDisclosure(cdp: Cdp, adapter: Adapter, timeoutMs = 20_000): Promise<void> {
  if (adapter.kind === "signup") return; // a sign-up makes no credit check
  const phrases = JSON.stringify(adapter.softPullPhrases.map((p) => p.toLowerCase()));
  try {
    await cdp.waitUntil(`(t => ${phrases}.some(p => t.includes(p)))((document.body?.innerText ?? "").toLowerCase())`, timeoutMs, "the soft-pull disclosure");
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("Timed out")) {
      throw new Error(`${adapter.name} no longer shows its soft-pull disclosure; stopping before entering any data`);
    }
    throw err;
  }
}

/**
 * Page-side check for CAPTCHAs and one-time-code prompts that a person has to handle.
 * Only CAPTCHA frames on screen count: sites such as Citi load an unrendered reCAPTCHA
 * frame on every page for background scoring, which asks nothing of the user, and Avant an
 * invisible reCAPTCHA's badge.
 */
const BLOCKER_PROBE = `(() => {
  ${DEEP}
  const shown = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden"; };
  // Nor does an invisible reCAPTCHA's badge (Avant's, size=invisible): a challenge it raises
  // opens in a separate frame, which counts.
  const frames = deepAll("iframe").filter(shown).map(f => f.src).filter(src => !/[?&]size=invisible(&|$)/.test(src)).join(" ");
  if (/recaptcha|hcaptcha|arkoselabs|funcaptcha|captcha/i.test(frames)) return "a CAPTCHA";
  // HUMAN (PerimeterX)'s "press and hold" check: a frame without a source over the whole page
  // (Vans), or a page of its own (Fabletics': "Before we continue... Fabletics needs to confirm
  // you're a human (and not a bot)").
  if (deepAll("#px-captcha, #px-captcha-modal, [id^=px-captcha]").some(shown)) return "a CAPTCHA";
  if (/\\b(confirm|verify|prove) (that )?you(['’]re| are) (a )?human\\b/i.test(document.body?.innerText ?? "")) return "a check that you're not a bot";
  // Only while the code is still to be entered: Nike's join form keeps its code box on the page
  // with the rest of the form, which is filled once the user has typed the code.
  if (deepAll('input[autocomplete="one-time-code"]').some(el => !el.value)) return "a verification code";
  // Code boxes the site doesn't mark up as such (Upgrade's "passcode", one box per digit).
  const codeBox = /passcode|one.?time|\\botp\\b|verification.?code/i;
  const named = el => [el.name, el.id, el.getAttribute("aria-label"), el.labels?.[0]?.innerText].filter(Boolean).join(" ");
  if (deepAll("input").some(el => el.type !== "password" && el.type !== "hidden" && shown(el) && !el.value && codeBox.test(named(el)))) return "a verification code";
  return "";
})()`;

/** Hands off to the user whenever the page is showing something only a person should complete. */
export async function handOffIfBlocked(ctx: AdapterContext): Promise<void> {
  const blocker = await ctx.cdp.evaluate<string>(BLOCKER_PROBE);
  if (blocker) await ctx.handOff(`The site is asking for ${blocker}. Complete it in the panel, then click Continue in the sidebar.`);
}
