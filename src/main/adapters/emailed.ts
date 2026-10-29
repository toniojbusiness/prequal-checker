import { msg } from "../../shared/i18n";
import { DEEP } from "../cdp";
import { blockerShowing, codeStepShowing, type SiteBlocker } from "./guards";
import { clickButton, fillSteps } from "./stepFiller";
import type { AdapterContext } from "./types";

/** A code box that shows again this soon after a code from the email was typed: the site turned it down. */
const REFUSED_MS = 30_000;

/** How long a typed code may take to be sent and leave its step. */
const SENT_MS = 10_000;

const sel = (pqId: string) => `[data-pq-id="${pqId}"]`;

/**
 * Page-side: the code boxes on screen, still empty, tagged with data-pq-id, in page order: the
 * site blocker's own (`selector`, an input or the element holding it), else a box marked
 * autocomplete="one-time-code", else one named like a code box, else a lone numeric or short
 * box. A box taking one character is one of several, one per digit (Lenovo's, KAYAK's): all of
 * those in its form come back. So do 4 to 8 boxes found together in one form that set no length
 * (Booking.com's six, each "character N of 6"): one per character too.
 */
const CODE_BOXES = (selector: string | undefined) => `(() => {
  ${DEEP}
  const shown = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  const typeable = el => el.matches("input") && !el.disabled && !el.readOnly && !el.value
    && !["password", "hidden", "checkbox", "radio", "submit", "button", "email", "search", "file"].includes(el.type) && shown(el);
  const named = el => [el.name, el.id, el.getAttribute("aria-label"), el.placeholder, el.labels?.[0]?.innerText].filter(Boolean).join(" ");
  const codeBox = /passcode|one.?time|\\botp\\b|verification.?code|\\bcode\\b|\\bdigit\\b/i;
  const tag = el => (el.dataset.pqId ??= "pq" + Math.random().toString(36).slice(2, 10));
  const selector = ${JSON.stringify(selector ?? "")};
  const inputs = deepAll("input").filter(typeable);
  const boxes = [
    selector ? deepAll(selector).flatMap(el => el.matches("input") ? [el] : deepAll("input", el)).filter(typeable) : [],
    inputs.filter(el => el.autocomplete === "one-time-code"),
    inputs.filter(el => codeBox.test(named(el))),
    inputs.filter(el => el.inputMode === "numeric" || (el.maxLength >= 4 && el.maxLength <= 8)),
  ].find(found => found.length) ?? [];
  const first = boxes[0];
  if (!first) return [];
  const group = first.closest("form") ?? first.parentElement?.parentElement ?? document.body;
  if (boxes.length >= 4 && boxes.length <= 8 && boxes.every(el => el.maxLength <= 1 && deepContains(group, el))) return boxes.map(tag);
  // A first box marked as the code's, followed by one-character boxes for the rest (Harris
  // Teeter's six "Digit N of 6" number boxes, only the first marked one-time-code, with no length):
  // one per character too.
  const rest = inputs.filter(el => el !== first && el.maxLength === 1 && deepContains(group, el));
  if (rest.length >= 3 && rest.length <= 7) return [first, ...rest].map(tag);
  if (first.maxLength !== 1) return [tag(first)];
  const form = first.closest("form") ?? first.parentElement?.parentElement ?? document.body;
  return inputs.filter(el => el.maxLength === 1 && deepContains(form, el)).map(tag);
})()`;

/** The buttons that send a typed code in, by their text. */
const SEND_CODE = /^(submit|send|verify|verify (code|email|my email|account)|confirm|confirm (code|email)|continue|next|done)$/i;

/**
 * Page-side: the button of the code box `box`'s own form (data-pq-id), or of the site blocker's
 * element `step` holding it, that sends the code in (SEND_CODE), shown and not greyed out,
 * tagged with a data-pq-id; or null, for none or several.
 */
const SEND_BUTTON = (box: string, step?: string) => `(() => {
  ${DEEP}
  const el = deepAll('[data-pq-id="${box}"]')[0];
  if (!el) return null;
  // The site blocker's own element is the step's whole box, button included (Etsy's).
  const own = ${JSON.stringify(step ?? "")} && deepAll(${JSON.stringify(step ?? "")}).find(s => deepContains(s, el));
  const form = own || el.closest("form") || el.parentElement?.parentElement?.parentElement || document.body;
  const re = new RegExp(${JSON.stringify(SEND_CODE.source)}, "i");
  // A web component's button (Etsy's <clg-button>) shows its host's wording through a slot, and
  // reads as having none of its own.
  const said = b => String(b.innerText || b.value || b.getAttribute("aria-label") || (b.getRootNode() instanceof ShadowRoot ? b.getRootNode().host.textContent : "") || "").trim();
  const sends = within => deepAll("button, input[type=submit], [role=button]", within)
    .filter(b => b.getClientRects().length > 0 && !b.disabled && b.getAttribute("aria-disabled") !== "true" && re.test(said(b)));
  // Else the page's one such button, where the step's markup holds none (Etsy's).
  const near = sends(form);
  const found = near.length === 1 ? near : sends(document.body);
  if (found.length !== 1) return null;
  return (found[0].dataset.pqId ??= "pq" + Math.random().toString(36).slice(2, 10));
})()`;

/**
 * Page-side: whether the code boxes (data-pq-ids) are boxes of a bigger form, its other boxes still
 * to fill: an empty box, list or text area shown beside them in their form (or the site blocker's
 * element `step`, or the box's surroundings, as SEND_BUTTON reads them). Nike's join form shows its
 * code's box among its name and birthday boxes, and its create button sends them all.
 */
const IN_BIGGER_FORM = (boxes: string[], step?: string) => `(() => {
  ${DEEP}
  const els = ${JSON.stringify(boxes)}.map(id => deepAll('[data-pq-id="' + id + '"]')[0]).filter(Boolean);
  const el = els[0];
  if (!el) return false;
  const own = ${JSON.stringify(step ?? "")} && deepAll(${JSON.stringify(step ?? "")}).find(s => deepContains(s, el));
  const form = own || el.closest("form") || el.parentElement?.parentElement?.parentElement || document.body;
  const shown = b => b.getClientRects().length > 0 && getComputedStyle(b).visibility !== "hidden";
  const skip = ["hidden", "submit", "button", "reset", "image", "file", "checkbox", "radio", "search"];
  return deepAll("input, select, textarea", form).some(b => !els.includes(b) && shown(b) && !b.disabled && !b.readOnly
    && !(b.tagName === "INPUT" && skip.includes(b.type)) && !b.value);
})()`;

/**
 * Page-side: gives the code box (data-pq-id) the keyboard focus, for Enter to send it as a person
 * sends a code box with no button of its own. True once it has it.
 */
const FOCUS_LAST = (box: string) => `(() => {
  ${DEEP}
  const el = deepAll('[data-pq-id="${box}"]')[0];
  if (!el || el.getClientRects().length === 0) return false;
  el.focus();
  return deepContains(el, deepActive());
})()`;

/** Whether `blocker`, as the probe names it, is a code the site emailed: the global code check's, or a site blocker marked so. */
export function isEmailedCode(blocker: string, blockers: readonly SiteBlocker[]): boolean {
  return blocker === "a verification code" || blockers.some((b) => b.emailed && b.what === blocker);
}

/** Resolves once the page no longer shows `blocker` (the user entered the code), or `stop` is aborted. */
async function untilGone(ctx: AdapterContext, blockers: readonly SiteBlocker[], blocker: string, stop: AbortController): Promise<void> {
  while (!stop.signal.aborted) {
    await ctx.cdp.sleep(1000);
    const showing = await blockerShowing(ctx.cdp, blockers).catch((err) => {
      if (err instanceof DOMException && err.name === "AbortError") throw err;
      return blocker; // a page being replaced: read again
    });
    if (showing !== blocker) stop.abort();
  }
}

/** How long a site may take to check a code typed in, emptying its boxes meanwhile. */
const CHECK_MS = 5000;

/** How long apart the code's characters are typed, then on the slower try once a box didn't keep them all. */
const KEY_DELAYS_MS = [60, 200];

/**
 * Page-side: what the boxes (data-pq-ids) hold, joined, letters and digits only, or null once any
 * is gone (the site took the code and moved on).
 */
const BOXES_HOLD = (boxes: string[]) => `(() => {
  ${DEEP}
  const els = ${JSON.stringify(boxes)}.map(id => deepAll('[data-pq-id="' + id + '"]')[0]);
  if (els.some(el => !el || el.getClientRects().length === 0)) return null;
  return els.map(el => el.value).join("").replace(/[^a-z0-9]/gi, "");
})()`;

/** Clicks `box` and checks it has the keyboard focus, so what is typed goes nowhere else. */
async function focusBox(ctx: AdapterContext, box: string): Promise<void> {
  const { cdp } = ctx;
  const has = () => cdp.evaluate<boolean>(`(() => { ${DEEP} const el = deepAll(${JSON.stringify(sel(box))})[0]; const active = deepActive(); return !!el && !!active && deepContains(el, active); })()`);
  // A box the site moved the focus to as the last character went in is typed into as it is.
  if (await has()) return;
  await cdp.click(sel(box));
  const focused = await has();
  if (!focused) throw new Error(msg("something else on the page has the keyboard focus"));
}

/**
 * Types `code` into the boxes CODE_BOXES found, a key at a time: one box, or one character per
 * box. Each box is emptied first. Once typed, the boxes are read back: boxes that didn't keep it
 * all (a box that drops keys typed too fast, a split box that takes only some) are typed again,
 * slower, once. Returns whether the boxes hold the code, or have gone with it.
 */
async function typeCode(ctx: AdapterContext, boxes: string[], code: string, stillAsked: () => Promise<boolean>): Promise<boolean> {
  const { cdp } = ctx;
  // A box per character moves the focus on by itself as each is typed; each is clicked anyway, so
  // a box that doesn't still gets its character. Several boxes that aren't one per character take
  // it all from the first.
  const each = boxes.length > 1 && boxes.length === code.length;
  const typed = (held: string | null) => held === null || held.toLowerCase() === code.replace(/[^a-z0-9]/gi, "").toLowerCase();
  for (const delayMs of KEY_DELAYS_MS) {
    for (const [i, box] of (each ? boxes : boxes.slice(0, 1)).entries()) {
      await focusBox(ctx, box);
      // Only a box holding something is cleared: Backspace in an empty one goes back a box in many.
      if (await cdp.evaluate<boolean>(`(() => { ${DEEP} const el = deepAll(${JSON.stringify(sel(box))})[0]; el.select?.(); return !!el.value; })()`)) {
        await cdp.press("Backspace");
        await cdp.sleep(delayMs);
      }
      await cdp.typeKeys(each ? code[i]! : code, delayMs);
    }
    // Sites check the code as the last character goes in, and can redraw or empty the boxes
    // meanwhile, taking a few seconds over it: a step that has gone took the code. Boxes emptied
    // are never typed into again (that would send the code twice); only boxes holding part of it,
    // a box that dropped keys, get the slower try.
    let held: string | null = "";
    for (const deadline = Date.now() + CHECK_MS; Date.now() < deadline; ) {
      await cdp.sleep(1000);
      held = await cdp.evaluate<string | null>(BOXES_HOLD(boxes));
      if (typed(held)) return true;
      if (held !== "") break;
      if (!(await stillAsked())) return true;
    }
    if (held === "") return false;
  }
  return false;
}

/**
 * For an emailed-code step (isEmailedCode) on a site whose code Gmail can read (ctx.email): waits
 * for the email, types its code into the code box, and clicks the declaration's `confirm` button
 * if it names one. A code box among a form's other boxes still to fill goes in with them; a code
 * step of its own is sent with its form's button, else Enter, where nothing else sent it. A step
 * that still shows 10 s later goes to the user, the code typed in. The user can type the code in
 * the panel meanwhile, which ends the wait. Returns true once the code is in (a step of its own:
 * once it has gone), or why it isn't, as a sentence for the hand-off to lead with ("" when the wait
 * was stopped). The code is typed and dropped: never logged or kept.
 */
export async function enterEmailedCode(ctx: AdapterContext, blockers: readonly SiteBlocker[], blocker: string): Promise<true | string> {
  const email = ctx.email;
  if (email?.kind !== "code") return "";
  if (email.typedAt && Date.now() - email.typedAt < REFUSED_MS) {
    email.typedAt = undefined;
    return email.typedFrom === "phone" ? msg("The site didn't take the code from your phone.") : msg("The site didn't take the code from your email.");
  }
  const stop = new AbortController();
  // Ends with the wait, or with the run, which the read then reports.
  const watching = untilGone(ctx, blockers, blocker, stop).catch(() => undefined);
  let read: Awaited<ReturnType<typeof email.read>>;
  try {
    read = await email.read(stop.signal);
  } finally {
    stop.abort();
    await watching;
  }
  // Stopped early: the code box went, the user having entered the code.
  if (!("found" in read)) return read.missing === "" ? true : read.missing;
  return enterCode(ctx, blockers, blocker, read.found, read.from ?? "email");
}

/**
 * Types `code` into the code box of the code step `blocker` (of `blockers`), and sends it as
 * enterEmailedCode does: the code from the user's email, or one they typed on their paired phone
 * (`from`, src/main/phone/remote.ts) while the run waited on it. Returns true once the code is in, or
 * why it isn't, as a sentence for the hand-off to lead with. The code is typed and dropped.
 */
export async function enterCode(ctx: AdapterContext, blockers: readonly SiteBlocker[], blocker: string, code: string, from: "email" | "phone"): Promise<true | string> {
  const email = ctx.email?.kind === "code" ? ctx.email : undefined;
  const fromEmail = from === "email";
  const what = blockers.find((b) => b.what === blocker);
  let boxes: string[] = [];
  try {
    boxes = await ctx.cdp.evaluate<string[]>(CODE_BOXES(what?.selector));
    if (!boxes.length) return fromEmail ? msg("The code reached your Gmail, but I couldn't find the box to type it in.") : msg("Your phone sent the code, but I couldn't find the box to type it in.");
    // A site can clear its box as it takes the code: the step gone is the code taken (Harris Teeter's).
    const stillAsked = async () => (await blockerShowing(ctx.cdp, blockers).catch(() => blocker)) === blocker;
    if (!(await typeCode(ctx, boxes, code, stillAsked))) return fromEmail ? msg("The code reached your Gmail, but the box didn't keep all of it.") : msg("Your phone sent the code, but the box didn't keep all of it.");
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    const problem = err instanceof Error ? err.message : String(err);
    return fromEmail ? msg("The code reached your Gmail, but I couldn't type it in ({problem}).", { problem }) : msg("Your phone sent the code, but I couldn't type it in ({problem}).", { problem });
  }
  if (email) Object.assign(email, { typedAt: Date.now(), typedFrom: from });
  ctx.log(fromEmail ? msg("Typed the code from your email") : msg("Typed the code from your phone"));
  // A declared button the page no longer shows by its words (Eventbrite's "Submit", gone in a run
  // on 2026-10-17): the code is sent as a step with no declared button is, below.
  let confirmed = false;
  if (email?.confirm) {
    try {
      await clickButton(ctx.cdp, email.confirm, 10_000);
      confirmed = true;
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") throw err;
      ctx.log(msg("Couldn't find the site's button that sends the code by its words, so sending it with the button beside the box, else Enter"));
    }
  }
  // A code box of a bigger form, its other boxes still to fill, goes in with them: the run fills
  // the rest, and the form's own button sends it all (Nike's).
  if (!email?.confirm && (await ctx.cdp.evaluate<boolean>(IN_BIGGER_FORM(boxes, what?.selector)))) return true;
  // The site checks the code, and moves on or says it's wrong. A code step that still shows a
  // moment after its box is filled, with no declared button, is sent once: by its own form's button
  // (SEND_CODE: Etsy's "Submit", Booking.com's "Verify email"), else by Enter in its box, as a
  // person sends a box with no button (Musely's). The code is taken only once the step has gone:
  // its boxes gone or locked, and no code box left on screen. A box holding the code is no sign of
  // that (Musely's stayed, the code typed). One that still shows after that goes to the user.
  const typed = Date.now();
  const deadline = typed + SENT_MS;
  let sent = confirmed;
  do {
    await ctx.cdp.sleep(1000);
    if (await stepGone(ctx, boxes, blockers)) return true;
    if (!sent && Date.now() - typed > 2500) {
      sent = true;
      const button = await ctx.cdp.evaluate<string | null>(SEND_BUTTON(boxes[0]!, what?.selector));
      if (button) {
        ctx.log(msg("Sent the code with the button beside it"));
        await ctx.cdp.click(sel(button));
      } else if (await ctx.cdp.evaluate<boolean>(FOCUS_LAST(boxes.at(-1)!))) {
        ctx.log(msg("Sent the code with Enter, as its step has no button for it"));
        await ctx.cdp.pressEnter();
      }
    }
  } while (Date.now() < deadline);
  if (email) email.typedAt = undefined;
  return fromEmail ? msg("I typed the code from your email and sent it, but the site still shows its code step, so the account isn't made.") : msg("I typed the code from your phone and sent it, but the site still shows its code step, so the account isn't made.");
}

/**
 * Whether the code step the boxes (data-pq-ids) were on has gone: a box gone from the page or
 * locked (disabled or read-only, the code taken), and no code step showing (codeStepShowing),
 * which a site that draws its boxes anew would otherwise pass for gone. Not while the page is
 * being replaced: it is read again.
 */
async function stepGone(ctx: AdapterContext, boxes: string[], blockers: readonly SiteBlocker[]): Promise<boolean> {
  try {
    const left = await ctx.cdp.evaluate<boolean>(`(() => {
      ${DEEP}
      return ${JSON.stringify(boxes)}.some(id => { const el = deepAll('[data-pq-id="' + id + '"]')[0]; return !el || el.getClientRects().length === 0 || el.disabled || el.readOnly; });
    })()`);
    return left && !(await codeStepShowing(ctx.cdp, blockers));
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    return false;
  }
}

/** followEmailedLink's message once it has opened the link. */
export const LINK_OPENED = msg("Sign-up sent, and the link it emailed you is open in the panel. Finish anything it asks there.");

/** A password box a site's script shows as text, holding a password the site made up (WordPress's #pass1). */
const REVEALED_PASSWORD = 'input[data-reveal][type="text"]';

/** followEmailedLink's message once the page its link opened took the password (EmailedLink.setPassword). */
export const PASSWORD_SET = msg("Sign-up sent, the link it emailed you was opened, and the password set.");

/**
 * Once a sign-up whose site emails a link (EmailedLink) has been sent: waits for the email in
 * Gmail and opens its link in the panel, only on the declared domain and within the site's
 * allowed domains (the reader checks both, the panel's guard again). Where the page it opens asks
 * for the password (`setPassword`, its button), fills it with the saved one and sends it. Returns
 * what the run's final message should say, or null to keep the usual one.
 */
export async function followEmailedLink(ctx: AdapterContext, setPassword?: RegExp): Promise<string | null> {
  if (ctx.email?.kind !== "link") return null;
  const read = await ctx.email.read();
  if (!("found" in read)) return read.missing ? msg("Sign-up sent. {@missing} Open the link in that email yourself to finish the account.", { missing: read.missing }) : null;
  ctx.log(msg("Opening the link from your email"));
  await ctx.cdp.goto(read.found);
  if (!setPassword) return LINK_OPENED;
  // WordPress's set-password page shows the password it generated in its box as text (#pass1,
  // revealed by its script): that box is hidden again, so the saved password goes in, not the site's.
  await ctx.cdp.waitFor(`input[type="password"], ${REVEALED_PASSWORD}`, 30_000);
  await ctx.cdp.sleep(1000);
  await ctx.cdp.evaluate(`void document.querySelectorAll(${JSON.stringify(REVEALED_PASSWORD)}).forEach(el => { el.type = "password"; })`);
  const outcome = await fillSteps(ctx, { next: /(?!)/, submit: setPassword, signUp: true, form: 'form:has(input[type="password"])', maxSteps: 2 });
  return outcome === "submitted" ? PASSWORD_SET : LINK_OPENED;
}
