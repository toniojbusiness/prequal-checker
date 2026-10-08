import type { Cdp } from "../cdp";
import type { Adapter, AdapterContext } from "./types";

/** Waits for the soft-pull disclosure; sites often render their content a moment after loading. */
export async function requireSoftPullDisclosure(cdp: Cdp, adapter: Adapter, timeoutMs = 20_000): Promise<void> {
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

/** Page-side check for CAPTCHAs and one-time-code prompts that a person has to handle. */
const BLOCKER_PROBE = `(() => {
  const frames = [...document.querySelectorAll("iframe")].map(f => f.src).join(" ");
  if (/recaptcha|hcaptcha|arkoselabs|funcaptcha|captcha/i.test(frames)) return "a CAPTCHA";
  if (document.querySelector('input[autocomplete="one-time-code"]')) return "a verification code";
  return "";
})()`;

/** Hands off to the user whenever the page is showing something only a person should complete. */
export async function handOffIfBlocked(ctx: AdapterContext): Promise<void> {
  const blocker = await ctx.cdp.evaluate<string>(BLOCKER_PROBE);
  if (blocker) await ctx.handOff(`The site is asking for ${blocker}. Complete it in the panel, then click Continue.`);
}
