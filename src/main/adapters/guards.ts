import { beforeContinue } from "../../shared/handOff";

export { beforeContinue } from "../../shared/handOff";
import { mark, msg } from "../../shared/i18n";
import { DEEP, type Cdp } from "../cdp";
import { enterEmailedCode, isEmailedCode } from "./emailed";
import type { FillOutcome } from "./stepFiller";
import type { Adapter, AdapterContext } from "./types";

/** Waits for the soft-pull disclosure; sites often render their content a moment after loading. */
export async function requireSoftPullDisclosure(cdp: Cdp, adapter: Adapter, timeoutMs = 20_000): Promise<void> {
  // Neither a sign-up nor a quote makes a credit check, and a hard-pull application says it makes
  // one: only a prequalification must show it is a soft pull.
  if (adapter.kind === "signup" || adapter.kind === "quote" || adapter.kind === "hardpull") return;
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
 * A site's own sign of something only a person can complete (StepRules.blockers), e.g. a code
 * box the global checks don't know: page text, a selector, or both (either one showing counts).
 */
export interface SiteBlocker {
  /** Page wording that shows only while the blocker does, e.g. /enter the code we sent/i. */
  text?: RegExp;
  /** An element that shows only while the blocker does. An input or textarea counts while empty. */
  selector?: string;
  /** What the hand-off names, after "The site is asking for": e.g. "the code it emailed you". */
  what: string;
  /**
   * A code the site emailed: on a site whose email Gmail can read (SignupAdapter.emailed), the
   * run types it from there before handing it to the user, as for the global code check's.
   */
  emailed?: boolean;
}

/**
 * Imperva (Incapsula)'s challenge, which replaces the page with a full-page frame of its own
 * (H-E-B's log-in page): for an adapter waiting on either its page or the challenge.
 */
export const IMPERVA_CHALLENGE = 'iframe[src*="_Incapsula_Resource"]';

/**
 * What the probe calls a bot check that clears itself once it has looked at the browser
 * (DataDome's device check): waited out before it counts as one to hand off.
 */
const DEVICE_CHECK: string = mark("a check of your browser");

/**
 * A CAPTCHA drawn on the page as a checkbox reading "I'm not a robot", without a CAPTCHA frame
 * (SAP Customer Data Cloud's, on Carhartt's create form).
 */
const ROBOT_BOX: string = mark("an \"I'm not a robot\" box");

/**
 * Cloudflare Turnstile's "Verify you are human" box, on a site's own page (World Market's account
 * pages load it). It often clears itself once it has looked at the browser, so it is waited out
 * like the device check before it counts as one to tick.
 */
const TURNSTILE: string = mark("Cloudflare's \"Verify you are human\" box");

/**
 * Cloudflare's challenge page ("Just a moment...", "Performing security verification"), which
 * replaces the site's page and moves on to it by itself once it has looked at the browser.
 */
const CLOUDFLARE_CHECK: string = mark("Cloudflare's check that you are human");

/** Bot checks that can clear themselves, given a few seconds. */
const SELF_CLEARING = [DEVICE_CHECK, TURNSTILE, CLOUDFLARE_CHECK];

/** Whether a blocker is a bot check that can clear itself (blockerLeft waits for it). */
export function clearsItself(blocker: string): boolean {
  return SELF_CLEARING.includes(blocker);
}

/** Whether a blocker is a CAPTCHA, framed or on the page: one ctx.captchaAtSubmit leaves for the submit. */
export function isCaptcha(blocker: string): boolean {
  return blocker === "a CAPTCHA" || blocker === ROBOT_BOX || blocker === TURNSTILE;
}

/** A blocker as a hand-off names what to do with it: "the CAPTCHA" for "a CAPTCHA". */
export function theBlocker(blocker: string): string {
  return blocker.replace(/^an? /, "the ");
}

/**
 * Page-side check for CAPTCHAs and one-time-code prompts that a person has to handle, a site's
 * own blockers first. Only CAPTCHA frames on screen count: sites such as Citi load an unrendered
 * reCAPTCHA frame on every page for background scoring, which asks nothing of the user, and
 * Avant an invisible reCAPTCHA's badge.
 */
const BLOCKER_PROBE = (blockers: readonly SiteBlocker[]) => `(() => {
  ${DEEP}
  // A page can patch getBoundingClientRect to return nothing for frames (Bath & Body Works'), and
  // HUMAN's bot check page (Wayfair's) hands out frames that can't be measured.
  const shown = el => { try { const r = el.getBoundingClientRect(); return !!r && r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden"; } catch { return false; } };
  // Nor does an invisible reCAPTCHA's badge (Avant's, size=invisible): a challenge it raises
  // opens in a separate frame, which counts.
  const frames = deepAll("iframe").filter(shown).map(f => f.src).filter(src => !/[?&]size=invisible(&|$)/.test(src)).join(" ");
  // The site's own, before the CAPTCHA a site may leave for its submit (ctx.captchaAtSubmit).
  for (const b of ${JSON.stringify(blockers.map((b) => ({ text: b.text && [b.text.source, b.text.flags], selector: b.selector, what: b.what })))}) {
    if (b.text && new RegExp(b.text[0], b.text[1]).test(document.body?.innerText ?? "")) return b.what;
    if (b.selector && deepAll(b.selector).some(el => shown(el) && !(el.matches("input, textarea") && el.value))) return b.what;
  }
  // DataDome's device check (geo.captcha-delivery.com/interstitial/), a full-page frame that
  // clears itself, before its slider (/captcha/), which a person has to do.
  if (/\\bcaptcha-delivery\\.com\\/interstitial\\//i.test(frames)) return ${JSON.stringify(DEVICE_CHECK)};
  // AWS WAF's challenge page (Backcountry's): a blank page running its challenge.js, which
  // reloads the site once the browser passes.
  if (!(document.body?.innerText ?? "").trim() && document.querySelector('script[src*="awswaf.com"][src*="/challenge.js"]')) return ${JSON.stringify(DEVICE_CHECK)};
  if (/recaptcha|hcaptcha|arkoselabs|funcaptcha|captcha/i.test(frames)) return "a CAPTCHA";
  // While unticked; its label is tied to it, wraps it or follows it.
  const robot = /^i('|’)?m not a robot$/i;
  const saysRobot = el => [el.getAttribute("aria-label"), el.matches("input") ? "" : el.innerText, ...[...(el.labels ?? [])].map(l => l.innerText), el.nextElementSibling?.matches("label") ? el.nextElementSibling.innerText : ""]
    .some(t => robot.test((t || "").trim()));
  if (deepAll('input[type=checkbox], [role=checkbox]').some(el => !el.checked && el.getAttribute("aria-checked") !== "true" && saysRobot(el)
    && (shown(el) || [...(el.labels ?? [])].some(shown)))) return ${JSON.stringify(ROBOT_BOX)};
  // Cloudflare's interstitial (Famous Footwear's "Performing security verification ... Verify
  // you are human") keeps its checkbox frame in a closed shadow root, so it is known by its page.
  if (document.title === "Just a moment..." || /\\bverify you are human\\b/i.test(document.body?.innerText ?? "")) return ${JSON.stringify(CLOUDFLARE_CHECK)};
  // Cloudflare Turnstile's widget keeps its frame in a closed shadow root too, beside its answer
  // box (cf-turnstile-response), which it fills once it is satisfied: a widget on screen whose
  // box is still empty. Its frame (challenges.cloudflare.com) where it can be seen.
  if (deepAll('input[name="cf-turnstile-response"]').some(el => !el.value && el.parentElement && shown(el.parentElement))
    || /\\bchallenges\\.cloudflare\\.com\\//i.test(frames)) return ${JSON.stringify(TURNSTILE)};
  // Imperva's challenge frame, from the site's own /_Incapsula_Resource address.
  if (deepAll(${JSON.stringify(IMPERVA_CHALLENGE)}).some(shown)) return "a check that you are human";
  // Bot checks drawn without a CAPTCHA frame (Bath & Body Works' "Press & Hold to confirm you are
  // a human (and not a bot)"), which replace the page.
  if (/\\bpress (&|and) hold\\b|\\b(confirm|verify) (that )?you('| a)re (a )?human\\b/i.test(document.body?.innerText ?? "")) return "a bot check";
  // HUMAN (PerimeterX)'s "press and hold" check: frames without a source (Wayfair's, Vans' over
  // the whole page).
  if (deepAll("#px-captcha, #px-captcha-modal, [id^=px-captcha]").some(shown)) return "a bot check";
  // Only while the code is still to be entered: Nike's join form keeps its code box on the page
  // with the rest of the form, which is filled once the user has typed the code. Only a box on
  // screen: Kroger's sign-up carries its code box hidden from the start, until the code is sent.
  if (deepAll('input[autocomplete="one-time-code"]').some(el => shown(el) && !el.value)) return "a verification code";
  // Code boxes the site doesn't mark up as such (Upgrade's "passcode", one box per digit).
  // Dick's: "Enter the 6-digit code", in a box named "code". Harris Teeter's: "Digit 1 of 6".
  const codeBox = /passcode|one.?time|\\botp\\b|verification.?code|\\b\\d[- ]?digit code\\b|\\bdigit \\d of \\d\\b/i;
  const named = el => [el.name, el.id, el.getAttribute("aria-label"), el.labels?.[0]?.innerText].filter(Boolean).join(" ");
  if (deepAll("input").some(el => el.type !== "password" && el.type !== "hidden" && shown(el) && !el.value && codeBox.test(named(el)))) return "a verification code";
  return "";
})()`;

/**
 * Page-side: what the page is showing that only a person should complete, by the global checks
 * alone (BLOCKER_PROBE without a site's own), or "" for nothing: for reading the page a run
 * failed on, once its Cdp is gone.
 */
export const GLOBAL_BLOCKER_PROBE = BLOCKER_PROBE([]);

/** What the page is showing that only a person should complete ("a CAPTCHA"), or "" for nothing. */
export function blockerShowing(cdp: Cdp, blockers: readonly SiteBlocker[] = []): Promise<string> {
  return cdp.evaluate<string>(BLOCKER_PROBE(blockers));
}

/**
 * Page-side check for an emailed-code step still on screen, whether or not its box holds a code:
 * a code box BLOCKER_PROBE knows, or a site blocker marked `emailed`, that the site hasn't locked
 * (disabled or read-only, as some do once the code is taken). BLOCKER_PROBE counts a code box only
 * while it is empty, so a code typed and never sent reads there as the step gone (Musely's).
 */
const CODE_STEP_PROBE = (blockers: readonly SiteBlocker[]) => `(() => {
  ${DEEP}
  const shown = el => { try { const r = el.getBoundingClientRect(); return !!r && r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden"; } catch { return false; } };
  const open = el => shown(el) && !el.disabled && !el.readOnly;
  for (const b of ${JSON.stringify(blockers.filter((b) => b.emailed).map((b) => ({ text: b.text && [b.text.source, b.text.flags], selector: b.selector })))}) {
    if (b.text && new RegExp(b.text[0], b.text[1]).test(document.body?.innerText ?? "")) return true;
    if (b.selector && deepAll(b.selector).some(el => el.matches("input, textarea") ? open(el) : shown(el))) return true;
  }
  if (deepAll('input[autocomplete="one-time-code"]').some(open)) return true;
  const codeBox = /passcode|one.?time|\\botp\\b|verification.?code|\\b\\d[- ]?digit code\\b|\\bdigit \\d of \\d\\b/i;
  const named = el => [el.name, el.id, el.getAttribute("aria-label"), el.labels?.[0]?.innerText].filter(Boolean).join(" ");
  return deepAll("input").some(el => el.type !== "password" && el.type !== "hidden" && open(el) && codeBox.test(named(el)));
})()`;

/**
 * Whether the page still shows an emailed-code step (CODE_STEP_PROBE), its box empty or holding a
 * code: a sign-up whose code step stays isn't made.
 */
export function codeStepShowing(cdp: Cdp, blockers: readonly SiteBlocker[] = []): Promise<boolean> {
  return cdp.evaluate<boolean>(CODE_STEP_PROBE(blockers));
}

/**
 * Waits up to 15 s for a bot check that can clear itself to go, and returns what the page shows
 * then: the site, something else to hand off (a device check can reload into a CAPTCHA), or the
 * same check if it stays.
 */
async function waitOut(cdp: Cdp, blockers: readonly SiteBlocker[], blocker: string, log: (message: string) => void): Promise<string> {
  const deadline = Date.now() + 15_000;
  if (clearsItself(blocker)) log(msg("The site is checking the browser, waiting for it to finish"));
  while (clearsItself(blocker) && Date.now() < deadline) {
    await cdp.sleep(500);
    blocker = await probeOr(cdp, blockers, blocker);
  }
  return blocker;
}

/** What blockerShowing finds, or `before` while a reload is replacing the page; read again then. */
function probeOr(cdp: Cdp, blockers: readonly SiteBlocker[], before: string): Promise<string> {
  return blockerShowing(cdp, blockers).catch((err) => {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    return before;
  });
}

/**
 * What the page is showing that only a person should complete, as blockerShowing tells, once the
 * bot checks that can clear themselves have had their time. Cloudflare's challenge page can stay
 * in the panel where a fresh load of the same address passes at once (Wrangler's, on every fresh
 * visit), so it is loaded again once, without the challenge's own query, before it counts.
 */
export async function blockerLeft(cdp: Cdp, blockers: readonly SiteBlocker[], log: (message: string) => void): Promise<string> {
  const blocker = await waitOut(cdp, blockers, await blockerShowing(cdp, blockers), log);
  if (blocker !== CLOUDFLARE_CHECK) return blocker;
  log("Cloudflare's check hasn't finished, loading the page again");
  const url = new URL(cdp.url());
  for (const key of [...url.searchParams.keys()]) if (key.startsWith("__cf_chl")) url.searchParams.delete(key);
  try {
    await cdp.goto(url.href);
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    log(msg("Couldn't load the page again ({problem})", { problem: err instanceof Error ? err.message : String(err) }));
  }
  return waitOut(cdp, blockers, await probeOr(cdp, blockers, blocker), log);
}

/**
 * Hands off to the user whenever the page is showing something only a person should complete,
 * by the global checks or the site's own `blockers`. Not a CAPTCHA on a site that has it ticked
 * with the submit (ctx.captchaAtSubmit). A code the site emailed is typed from Gmail first where
 * the site's email can be read there (ctx.email); the hand-off then says why it wasn't. Returns
 * whether it handed off, or typed the code.
 */
export async function handOffIfBlocked(ctx: AdapterContext, blockers: readonly SiteBlocker[] = []): Promise<boolean> {
  const blocker = await blockerLeft(ctx.cdp, blockers, (message) => ctx.log(message));
  if (!blocker || (isCaptcha(blocker) && ctx.captchaAtSubmit)) return false;
  const typed = ctx.email?.kind === "code" && isEmailedCode(blocker, blockers) ? await enterEmailedCode(ctx, blockers, blocker) : "";
  if (typed === true) return true;
  const asked = blocker === DEVICE_CHECK
    ? msg("The site's check of the browser hasn't finished. Wait for the site in the panel, doing anything it asks, then click Continue in the sidebar.")
    : blocker === ROBOT_BOX || blocker === TURNSTILE
      ? msg("The site is asking you to tick {@blocker}. Tick it in the panel, then click Continue in the sidebar.", { blocker: theBlocker(blocker) })
      : msg("The site is asking for {@blocker}. Complete it in the panel, then click Continue in the sidebar.", { blocker });
  await ctx.handOff(typed ? msg("{@typed} {@asked}", { typed, asked }) : asked);
  return true;
}

/** The blockers the probe names, and as hand-offs name them (theBlocker), for translation: the sites' own are in English. */
export const BLOCKER_NAMES = [
  mark("a CAPTCHA"), mark("the CAPTCHA"), mark("a check that you are human"), mark("the check that you are human"), mark("a bot check"), mark("the bot check"),
  mark("a verification code"), mark("the verification code"), mark("the check of your browser"), mark("the \"I'm not a robot\" box"),
] as const;

/**
 * A hand-off's reason for a YOLO run that parks it (the run ends, and the queue moves on): there
 * is no Continue to click by the time the user reads it, so the clause that says to click it,
 * from the last ", then", "; " or ". " before it, gives way to running the site again.
 */
export function parkedReason(reason: string): string {
  const before = beforeContinue(reason);
  return before ? msg("{@reason} Run it again to get back to this step.", { reason: before }) : msg("Run it again to get back to this step.");
}

/**
 * Page-side: whether the page shows a visitor signed in: a visible "Sign out" or "Log out" link or
 * button, or a greeting of the profile's first name ("Hi, Alex"). Where a sign-up's start page
 * leads a signed-in browser elsewhere, this is what tells.
 */
const SIGNED_IN = (firstName: string) => `(() => {
  ${DEEP}
  const shown = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  const said = el => (el.innerText || el.getAttribute("aria-label") || el.title || "").trim().replace(/\\s+/g, " ");
  if (deepAll("a, button, [role=button], [role=menuitem]").some(el => shown(el) && /^(sign|log) ?out$/i.test(said(el)))) return true;
  const greeting = ${JSON.stringify(greetingOf(firstName))};
  return !!greeting && new RegExp(greeting, "i").test(document.body?.innerText ?? "");
})()`;

/** A pattern for a page greeting the user by their first name ("Hi, Alex"), or "" without one. */
function greetingOf(firstName: string): string {
  return firstName ? `\\b(hi|hello|hey|welcome( back)?),? ${firstName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b` : "";
}

/**
 * Runs a sign-up's `fill`, and where it fails because the page it expected never came (a link or
 * button not found, a form not shown) while the panel shows the user signed in, counts that as
 * an existing account: a browser signed in to the site is sent past its sign-up pages (Dell's
 * home page then has no "Create Account", Grailed's sign-up page opens the site). Other failures,
 * and every failure on a page not signed in, stand.
 */
export async function fillOrSignedIn(adapter: Adapter, ctx: AdapterContext): Promise<FillOutcome> {
  try {
    return await adapter.fill(ctx);
  } catch (err) {
    if (adapter.kind !== "signup" || !(err instanceof Error) || !/^(Couldn't find the |Timed out waiting for )/.test(err.message)) throw err;
    const signedIn = await ctx.cdp.evaluate<boolean>(SIGNED_IN(ctx.profile.firstName)).catch(() => false);
    if (!signedIn) throw err;
    ctx.log(msg("The site shows you signed in already, so there is an account and nothing to create"));
    return "existing-account";
  }
}