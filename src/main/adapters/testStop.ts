import { msg } from "../../shared/i18n";
import { DEEP } from "../cdp";
import { HARD_INQUIRY } from "./softPull";

/**
 * A test run's guard (AdapterContext.testRun): what tells, before a step's button is clicked, that
 * the step may be the final one whatever the button says (stepFiller's testRunStopsAt). The page's
 * side is read with STEP_WORDING; what it says is judged here.
 */

/** What a step says, as STEP_WORDING reads it. */
export interface StepWording {
  /** The text on screen, a block (a paragraph, a list item, a box) a line, in page order. */
  lines: string[];
  /**
   * What sits behind something on screen: the names a link, button or icon carries without
   * showing them (aria-label, title, a tooltip's data-*), the text of what it opens (aria-controls,
   * aria-describedby, a "#id" href or data-target, a popover), a closed <details>, a tooltip.
   */
  behind: string[];
}

/**
 * Wording that says the step may send the check itself, beside whatever button it has: a
 * soft-inquiry, credit-report or consumer-report disclosure, an insurance score, an authorization
 * to obtain the user's credit information, or a "By clicking ..." consent naming the
 * pre-qualification, the pre-approval, the rate check, the credit or a consumer report. Purefy's
 * last step, "What is your social security number?" with "This is a soft inquiry, and it will not
 * affect your credit score.", has only a "Next", which sends it. Nationwide's "The basics" says
 * "use consumer reports ... including credit reports ... a credit-based insurance score"; State
 * Farm's Applicant Info "Consumer reports, including credit and insurance loss history reports,
 * will be ordered"; Allstate's About you "By clicking 'get started', you authorize Allstate to
 * obtain consumer reports".
 */
export const SENDS_CHECK = [
  // Also where "soft" is quoted or bracketed: Mariner's “soft” credit inquiry, Upstart's (soft) inquiry.
  /\bsoft["”’')\]]*[- ](credit[- ])?(inquiry|inquiries|pull|check)\b/i,
  /\bcredit reports?\b/i,
  /\bconsumer (credit )?reports?\b|\bconsumer reporting agenc/i,
  /\binsurance (credit )?scores?\b/i,
  /\bfair credit reporting act\b|\bFCRA\b/,
  /\bauthori[sz]e\b[^.]{0,160}\bto (obtain|order|request|access|pull|review|check|use)\b/i,
  /\b(we|they) (may|will|might) (also )?(obtain|order|request|access|pull|review|check)\b[^.]{0,160}\b(credit|reports?|scores?)\b/i,
  /\bby (clicking|selecting|submitting|tapping|pressing|continuing)\b[^.]{0,200}\b(pre-?qualif|pre-?approv|check my rate|credit|consumer reports?|insurance score)/i,
];

/**
 * The name of a credit disclosure, where its text sits behind a link, a button or a fold that
 * names it: Nationwide's "Credit Notice", a "Consumer Report Disclosure", a "Credit
 * authorization", two words between at most. Not a credit card's own disclosures.
 */
export const DISCLOSURE_NAME = /\b(credit(?![- ]cards?\b)|consumer[- ]reports?|consumer reporting|insurance[- ]scores?)(\s+[\w'’&-]+){0,2}?\s+(notices?|disclosures?|authori[sz]ations?|consents?)\b/i;

/** A prequalification's own button that names the check (a "Next: Check my rate"). */
export const CHECK_BUTTON = /\b(check (my |your )?rates?|pre-?qualif|pre-?approv|see (my |your )?(offers|rates?))\b/i;

/** A quote's button that reads as showing it: "Get my quote", "See your price", "View quotes", "Calculate". */
export const QUOTE_BUTTON = /^((see|get|view|show|reveal) (my |your |the )?(quotes?|prices?|pricing|rates?|premiums?)|calculate( (my |your )?(quote|price|rate|premium))?)\b/i;

/**
 * A quote's wording that the step's button asks for the quote: "By clicking 'Get my quote' ...",
 * or that what it sends is "used to provide you with insurance quotes" (Allstate's About you).
 */
export const SENDS_QUOTE = [
  /\bby (clicking|selecting|submitting|tapping|pressing|continuing)\b[^.]{0,200}\b(quotes?|prices?|pricing|premiums?)\b/i,
  /\b(used|needed) to (provide|give|generate|calculate|prepare|show) (you )?(with )?(your |an? )?(insurance )?(quotes?|prices?|premiums?)\b/i,
];

/**
 * A box that agrees to a credit or consumer-report check: State Farm's consumerReportConsent, a
 * "credit authorization", a "Credit Profile Authorization" (Happen Bank's and Regional Finance's
 * boxes, whose labels run their links' names together: "...Privacy PolicyCredit Profile
 * Authorization", so no word boundary is asked for).
 */
export const CHECK_CONSENT_BOX = /consumer ?reports?|credit ?(profile ?)?(check|report|pull|inquiry|authori[sz]ation|consent)|insurance ?score|fcra/i;

/** What a step is to a test run: a prequalification's, or a quote's ("own-next" where the site gave its own `next`, which names a step). */
export type GuardedStep = "prequal" | "quote" | "quote-own-next";

/** A line's sentences, each trimmed. */
function sentences(line: string): string[] {
  return line.split(/\n+|(?<=[.!?])\s+/).map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);
}

/** The first sentence of `texts` a pattern of `res` finds, a long one cut to 160 characters around what it found, or "". */
function firstSaying(texts: readonly string[], res: readonly RegExp[]): string {
  for (const text of texts) {
    for (const said of sentences(text)) {
      const found = res.map((re) => re.exec(said)).find((m) => m !== null);
      if (!found) continue;
      if (said.length <= 160) return said;
      const from = Math.max(0, Math.min(found.index - 60, said.length - 160));
      return `${from ? "..." : ""}${said.slice(from, from + 160)}${from + 160 < said.length ? "..." : ""}`;
    }
  }
  return "";
}

/**
 * Why a test run must not click the step's `button` (its text), as the step may be the final one
 * whatever the button says: a prequalification's CHECK_BUTTON or a quote's QUOTE_BUTTON (not where
 * the site's own `next` names it), SENDS_CHECK wording, a hard inquiry (HARD_INQUIRY) or a
 * DISCLOSURE_NAME on screen or behind something on it, a quote's SENDS_QUOTE wording, or a CHECK_CONSENT_BOX among `boxes` (the
 * step's checkboxes on screen, by their name and PageField.haystack). Empty when nothing says so.
 *
 * `standing` is a prequalification's own standing notice (StepRules.standingNotice): the sentences
 * it matches are the same on every step of the flow, so they say nothing of this one and are read
 * past, on screen and behind something. Only those sentences: the button, the boxes and every
 * other sentence still count, a hard inquiry's among them.
 */
export function testStopReason(step: GuardedStep, wording: StepWording, button: string, boxes: ReadonlyArray<{ name: string; haystack: string }> = [], standing?: RegExp): string {
  if (step === "prequal" && CHECK_BUTTON.test(button)) return msg("its button \"{button}\" names the check", { button });
  if (step === "quote" && QUOTE_BUTTON.test(button)) return msg("its button \"{button}\" shows the quote", { button });
  const box = boxes.find((b) => CHECK_CONSENT_BOX.test(b.haystack));
  if (box) return msg("it holds the box \"{box}\", which agrees to a credit or consumer report", { box: box.name.slice(0, 120) });
  const quote = step !== "prequal";
  // A standing notice is a prequalification's only: a quote's steps are read whole.
  const past = (texts: readonly string[]) => (standing && !quote ? texts.map((text) => sentences(text).filter((s) => !standing.test(s)).join("\n")) : texts);
  // A step that mentions a hard inquiry is never one a test run goes on from, whatever else it says.
  const said = firstSaying(past(wording.lines), [...SENDS_CHECK, HARD_INQUIRY, DISCLOSURE_NAME, ...(quote ? SENDS_QUOTE : [])]);
  if (said) return msg("it says \"{said}\"", { said });
  const behind = firstSaying(past(wording.behind), [...SENDS_CHECK, HARD_INQUIRY, DISCLOSURE_NAME]);
  return behind ? msg("it holds \"{said}\" behind a link or button", { said: behind }) : "";
}

// Hard-pull applications (AdapterContext.hardPull): the application guard. The app never clicks
// anything that may send one, in any mode, so every step's button is judged as a test run's is,
// and more strictly: a step that may send the application is where a real run stops for the user,
// and where a test run stops before typing anything.

/**
 * The button the run would click to go on that reads as sending, signing or agreeing to the
 * application: "Submit", "Submit application", "Apply", "I agree and submit", "Accept & continue",
 * "Sign and submit", "Confirm", "Finish", "Complete my application". Never "Sign in", "Sign up" or
 * "Sign out", which aren't, nor "Next" or "Continue" alone.
 */
export const APPLICATION_BUTTON = /\b(submit|apply|agree|accept|e-?sign|sign(?!\s*(in|up|out|on)\b)|authori[sz]e|consent|certify|finish|complete|confirm|send)\b/i;

/**
 * Wording that says the step sends, signs or agrees to the application, beside SENDS_CHECK's credit
 * wording and HARD_INQUIRY: an e-signature or electronic-records consent ("E-SIGN Act", "Consent to
 * electronic communications"), a "By clicking ... you agree / apply / authorize / certify ...", or
 * a certification that what was entered is true.
 */
export const SENDS_APPLICATION = [
  HARD_INQUIRY,
  /\b(e-?sign(ature)?s?|esign act|electronic (signatures?|records?|communications?|disclosures?|delivery))\b/i,
  /\bby (clicking|selecting|submitting|tapping|pressing|continuing|signing|checking)\b[^.]{0,200}\b(appl(y|ying|ication)|agree|consent|authori[sz]e|certify|acknowledge|accept|sign)\b/i,
  /\b(certify|attest|confirm)\b[^.]{0,80}\b(information|everything|statements?)\b[^.]{0,80}\b(true|accurate|correct|complete)\b/i,
];

/**
 * A box on an application's step that agrees, consents, authorizes, certifies or acknowledges
 * anything (the application's terms, a credit check, an e-signature consent): ticking it is part of
 * applying, so the run leaves it for the user (stepFiller's planFor), and a step that holds one
 * may send the application. Not one that adds an authorized user (Discover's), which agrees to nothing.
 */
export const APPLICATION_CONSENT_BOX = /\b(agree|accept|consent|authori[sz](e|es|ing|ation)\b|certif|acknowledg|attest|e-?sign|electronic (signature|record|communication|disclosure)|terms|conditions)|consumer ?reports?|credit ?(check|report|pull|inquiry|authori[sz]ation|consent)|fcra/i;

/**
 * A sentence that only tells the applicant to lift a credit freeze before applying ("If you placed a
 * freeze on your credit report, please contact the credit bureau(s) to lift the freeze before you
 * apply", U.S. Bank's on every step; Wells Fargo's "If you've frozen your credit, you'll need to
 * unfreeze it"): no step sends a check by saying it. One that also says the step authorizes,
 * obtains or checks anything, or "By clicking ...", still counts.
 */
function FREEZE_NOTICE(sentence: string): boolean {
  return /\b(freeze|frozen|unfreeze|security freeze)\b/i.test(sentence) && !/\bby (clicking|selecting|submitting|tapping|pressing|continuing|signing)\b|\bauthori[sz]|\b(obtain|pull|access|review|check|order|request)\b/i.test(sentence);
}

/** A hard-pull application's step, as the application guard reads it before anything on it is clicked. */
export interface ApplicationStep {
  /** The button the run would click to go on (the site's `next` or `skip`), or "" for none. */
  advance: string;
  /** The final button the site's `submit` names, where it shows with no `next`: the step is the last one. "" otherwise. */
  final: string;
  /** The step's checkboxes on screen, by their name and PageField.haystack. */
  boxes: ReadonlyArray<{ name: string; haystack: string }>;
  /** Whether it asks the SSN, on screen. */
  ssn: boolean;
}

/**
 * Why a hard-pull application's step may send the application, so nothing on it is clicked (a real
 * run stops there for the user to review and submit it, a test run before filling it), or "" for a
 * step the run may go on from: its last step (`final`); a button to go on with that reads as sending
 * or agreeing to it (APPLICATION_BUTTON); a box that agrees to it or its credit check
 * (APPLICATION_CONSENT_BOX); the SSN asked, as a step that asks it may be the one that sends (as
 * Purefy's did); or, on screen or behind something on it, credit or consumer-report wording
 * (SENDS_CHECK, DISCLOSURE_NAME), a hard inquiry, an e-signature consent or a "By clicking ..."
 * agreement (SENDS_APPLICATION).
 */
export function applicationStopReason(step: ApplicationStep, wording: StepWording): string {
  if (step.final) return msg("it is the application's last step, ending at \"{button}\"", { button: step.final });
  if (step.advance && APPLICATION_BUTTON.test(step.advance)) return msg("its button \"{button}\" may send or agree to the application", { button: step.advance });
  const box = step.boxes.find((b) => APPLICATION_CONSENT_BOX.test(b.haystack));
  if (box) return msg("it holds the box \"{box}\", which agrees to the application or its credit check", { box: box.name.slice(0, 120) });
  if (step.ssn) return "it asks your Social Security number";
  const said = firstSaying(wording.lines.flatMap((line) => sentences(line).filter((s) => !FREEZE_NOTICE(s))), [...SENDS_CHECK, DISCLOSURE_NAME, ...SENDS_APPLICATION]);
  if (said) return msg("it says \"{said}\"", { said });
  const behind = firstSaying(wording.behind, [...SENDS_CHECK, DISCLOSURE_NAME, ...SENDS_APPLICATION.slice(0, 2)]);
  return behind ? msg("it holds \"{said}\" behind a link or button", { said: behind }) : "";
}

/**
 * Page-side: the step's StepWording. Only what is on screen, or would be with the page scrolled
 * down, counts as a line: a flow that keeps its steps side by side (Capital One's) lays the ones not
 * showing past the window's edge, and their words aren't this step's. Text in shadow roots counts.
 * What is behind something counts where that something is on screen, or (a tooltip, a closed
 * <details>) where the nearest box drawn around it is.
 */
export const STEP_WORDING = `(() => {
  ${DEEP}
  const across = r => r.width > 0 && r.height > 0 && r.right > 0 && r.left < innerWidth;
  const clean = s => (s || "").replace(/[\\u200b-\\u200d\\u2060\\ufeff]/g, "").replace(/\\s+/g, " ").trim();
  const up = el => el.parentElement || el.getRootNode().host || null;
  const displays = new Map();
  const display = el => { if (!displays.has(el)) displays.set(el, getComputedStyle(el).display); return displays.get(el); };
  // A text's block: its nearest box that isn't inline, so "By clicking <strong>Next</strong>, I
  // consent ..." reads as one line.
  const blockOf = el => { for (let at = el; at; at = up(at)) if (!/^(inline|contents)$/.test(display(at))) return at; return el; };
  const roots = [document.body, ...deepAll("*").filter(el => el.shadowRoot).map(el => el.shadowRoot)].filter(Boolean);
  const blocks = new Map();
  for (const root of roots) {
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const el = node.parentElement;
      if (!el || !node.textContent.trim() || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName)) continue;
      if (!across(el.getBoundingClientRect()) || getComputedStyle(el).visibility === "hidden") continue;
      const block = blockOf(el);
      if (!blocks.has(block)) blocks.set(block, []);
      blocks.get(block).push(node.textContent);
    }
  }
  const lines = [...blocks.values()].map(parts => clean(parts.join(""))).filter(Boolean);
  const behind = [];
  const NAMES = ["aria-label", "title", "aria-description", "data-tooltip", "data-tip", "data-title", "data-content", "data-bs-content", "data-original-title", "data-bs-original-title"];
  const OPENS = ["aria-controls", "aria-describedby", "aria-details", "popovertarget"];
  const TRIGGERS = "a, button, summary, [role=button], [role=link], [aria-haspopup], [aria-expanded], [popovertarget], [data-toggle], [data-bs-toggle], [data-target], [data-bs-target], " + [...NAMES, ...OPENS].map(a => "[" + a + "]").join(", ");
  for (const el of deepAll(TRIGGERS)) {
    if (!across(el.getBoundingClientRect())) continue;
    for (const a of NAMES) { const v = clean(el.getAttribute(a)); if (v) behind.push(v); }
    const ids = OPENS.map(a => el.getAttribute(a) || "")
      .concat([el.getAttribute("data-target"), el.getAttribute("data-bs-target"), el.tagName === "A" ? el.getAttribute("href") : ""].map(s => /^#[\\w-]+$/.test(s || "") ? s.slice(1) : ""))
      .join(" ").split(/\\s+/).filter(Boolean);
    for (const id of ids) { const target = byId(el, id); if (target) behind.push(clean(target.textContent).slice(0, 4000)); }
  }
  const placed = el => { for (let at = el; at; at = up(at)) if (at.getClientRects().length) return across(at.getBoundingClientRect()); return false; };
  for (const el of deepAll("[role=tooltip], details:not([open])")) if (placed(el)) behind.push(clean(el.textContent).slice(0, 4000));
  return { lines, behind: behind.filter(Boolean) };
})()`;
