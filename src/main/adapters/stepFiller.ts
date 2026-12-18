import { msg, msgn } from "../../shared/i18n";
import { needOf, type PasswordVariant, type PrequalOutcome, type SiteQuestionEntry } from "../../shared/types";
import { DEEP, type Cdp } from "../cdp";
import { EMAIL_HAS_ACCOUNT } from "./accountExists";
import { CLEANTALK_MIN_MS, CLEANTALK_ON_PAGE, cleantalkSkip } from "./antiSpam";
import { closeOfferPopup } from "./kit/overlays";
import { blockerShowing, codeStepShowing, handOffIfBlocked, isCaptcha, theBlocker, type SiteBlocker } from "./guards";
import { nameOf, nextPassword, ruleFromMessage, savedPasswords, withPassword } from "./passwords";
import { missingFor, missingHandOff, plan, planSignUp, questionText, type Answer, type OptionalField, type Control, type FieldInfo, type LookupMatcher, type Matcher, type SiteQuestion } from "./questions";
import { HOLDS_VALUE, redactor } from "./redact";
import { answerControl, answerOf, findSiteQuestion, type AskedQuestion } from "./siteAnswers";
import { offerTerms } from "./offerTerms";
import { prequalResult, softPullSaid, submitDecision } from "./softPull";
import { APPLICATION_CONSENT_BOX, applicationStopReason, STEP_WORDING, testStopReason, type StepWording } from "./testStop";
import { describeReplies, type SiteReply } from "../siteReplies";
import type { AdapterContext } from "./types";

export interface StepRules {
  /**
   * Buttons that move to the next step. Whenever one is showing, the run clicks
   * it after filling the page. Keep it narrow: no other button is ever clicked.
   */
  next: RegExp;
  /** Buttons that skip an optional step with nothing to fill. */
  skip?: RegExp;
  /**
   * The button that submits the application. A page showing one and no Next
   * button is the final step: the run fills it and stops, so the user submits,
   * unless a YOLO run may submit it (AdapterContext.prequalSubmit).
   */
  submit: RegExp;
  /**
   * For sites whose prequalification can't finish without an account (Carvana): the button
   * that continues its sign-up or sign-in step once email and password are filled from the
   * profile. Without it, or without a saved password, account steps go to the user.
   */
  account?: RegExp;
  /** Page text that means offers or results are showing. The run stops without touching the page. */
  resultsPage?: RegExp;
  /**
   * Sign-up sites only: on the final step, tick required terms-of-service boxes (creating the
   * account means agreeing to them), untick optional marketing boxes the site ticks (emails,
   * offers, texts; see planSignUp), and click `submit` once nothing the site requires is left,
   * when ctx.allowSubmit says so. An optional field the profile's answer won't go into is emptied
   * and left, not handed to the user.
   */
  signUp?: boolean;
  /**
   * Pages where `next` may be clicked, by URL (origin and path). For sites whose create button
   * reads like their Next button (Dick's sign-up pages both say "Continue"): on every other
   * page a matching button is the create button, so the run stops there rather than advancing.
   */
  nextOnlyAt?: RegExp;
  /**
   * For sign-ups whose create button reads like their Next button (Victoria's Secret's
   * "Continue" leaves its email step, and creates the account on its form): the address of the
   * create-account page. There only `submit` counts and nothing advances; elsewhere only `next`.
   */
  createPage?: RegExp;
  /**
   * Pages where `next` may be clicked, by their text, for sites whose create button reads like
   * their Next button at one address (Kroger's sign-up says "Continue" on every step of its
   * "Step N of M"): e.g. text naming a step before the last. On every other page `next` counts
   * for nothing.
   */
  nextOnlyIfText?: RegExp;
  /** Pages where `submit` may be clicked, by their text (e.g. the last of "Step N of M"). */
  submitOnlyIfText?: RegExp;
  /**
   * CSS selector for the element holding the form, where the page has other forms too (a
   * newsletter box in the footer, a sign-in form beside the sign-up one): fields and buttons
   * outside it are left alone. A page without it is read whole.
   */
  form?: string;
  /**
   * Sign-ups only: CSS selector for the create form's new-password box, where the site marks it as
   * a saved one (autocomplete="current-password") and nothing else in its form tells it from a
   * sign-in form (trivago's "Create password" page holds only that box). Its form is filled.
   */
  newPassword?: string;
  maxSteps?: number;
  /**
   * Quotes only (fillQuote sets it), for a test run: a step whose page carries credit or
   * consumer-report wording, or whose button reads as showing the quote, is the last it fills
   * (testRunStopsAt). `ownNext`: `next` is the site's own, so a button it names moves between
   * steps whatever it reads (LawnStarter's "SEE MY PRICE" asks for the property next).
   */
  quote?: { ownNext: boolean };
  /**
   * Prequalifications only, for a test run: wording the site repeats on every step of its flow, a
   * footnote that says nothing of the step it is on (Upstart's "When you check your rate, we check
   * your credit report. This initial (soft) inquiry will not affect your credit score ..." under
   * each page). It would stop a test run on the first step, so the flow's last step could never be
   * read. A test run reads each step without the sentences this matches (testStopReason), and only
   * those: the SSN on screen, a box agreeing to a credit check, a button that names the check, any
   * other credit wording and the site's `submit` button still stop it. Match the footnote's own
   * sentences, whole and anchored, never a pattern that could find a step's consent ("By clicking
   * ..."), and set it only for a flow whose last step carries one of those other stops. It changes
   * nothing in a real run, whose final step is still read whole before anything is submitted
   * (submitDecision).
   */
  standingNotice?: RegExp;
  /**
   * A review-only rate check (PrequalAdapter.reviewOnly; fillRateCheck, kit/rateCheck.ts, sets
   * it): a lender's soft-pull rate check whose pages also say a hard inquiry follows once an offer
   * is accepted. It is filled for the user to review and submit, and the app never submits it, in
   * any mode, whatever the run says (runGuard): AdapterContext.allowSubmit and prequalSubmit count
   * for nothing, an older app's included, and `signUp`, `quote` and `account` neither. A real run
   * also stops, with the step filled, on the first step a test run would stop at (testRunStopsAt:
   * the SSN on screen, a box agreeing to a credit check, a button that names the check, credit or
   * hard-inquiry wording that isn't the site's standingNotice), so no button that may send the
   * check is ever clicked. AdapterContext.rateCheckSaid hears the lender's soft-inquiry sentence
   * on the step it stopped on.
   */
  reviewOnly?: boolean;
  /**
   * A hard-pull credit application (fillApplication, kit/application.ts, sets it; so does
   * AdapterContext.hardPull): nothing that may send it is ever clicked, in any mode. Each step is
   * judged before its button is (applicationStopReason): the first that may send the application
   * (its last, or one with a credit authorization, an e-signature consent, a box agreeing to it, the
   * SSN, or a button that submits or agrees) is filled and left for the user to review and submit
   * ("final-step"), and a test run stops before filling it. Its boxes that agree, consent, authorize
   * or certify are left for the user too: ticking them is part of applying. `signUp`, `quote`,
   * AdapterContext.allowSubmit and prequalSubmit count for nothing.
   */
  hardPull?: boolean;

  // A site's own rules, for what the global tables don't cover (docs/adding-a-site.md). Each
  // stays in the site file until a second site needs it; an engine task then moves it into the
  // global tables and deletes the copies.

  /**
   * Field rules checked before the global QUESTIONS, written with the answer helpers from
   * questions.ts (`text`, `choice`, `check`, `uncheck`, `leave`), e.g. a membership-type question
   * only this site asks. An id of a global question gets that question's handling (a sign-up's
   * "termsAgreement" is ticked).
   */
  questions?: SiteQuestion[];
  /**
   * Sign-ups only: the site's own wording for "this email already has an account" (e.g. "found
   * an online account with this email"), read where the global wording is: on a page without a
   * Next or create button, in the site's reply to a Next click that didn't move on, and on the
   * final step once it is filled (a lookup as the email is typed). The run then stops with
   * "existing-account".
   */
  existingAccount?: RegExp;
  /**
   * Sign-ups only: what the page says once the site has made the account, where it keeps its
   * address and a button like its create one (Pinterest's join dialog moves on to its own
   * onboarding, "Nice to meet you! What's your name?"). Read once the create button is clicked.
   */
  madeText?: RegExp;
  /**
   * Sign-ups only: hears the site turn its create button down (the page stayed and nothing says
   * the account was made), with what it said (its message, or its reply's; "" for nothing), before
   * the page is handed to the user: a platform's limit on new accounts counted
   * (kit/accountLimit.ts). It may throw, to end the run there.
   */
  createRefused?(said: string): void;
  /**
   * Sign-ups only: CSS selector for what the site shows in place of its next step when the email
   * has an account, where no wording or button tells the two apart (Tory Burch's "Welcome back"
   * sign-in step ends in a "SUBMIT" like its create step). Read at the start of every step,
   * before anything is filled: one showing stops the run with "existing-account".
   */
  existingAccountAt?: string;
  /**
   * Sign-ups only: the address (origin and path) of the site's account pages, signed in, where its
   * sign-up page sends a browser already signed in (American Eagle's create page opens its
   * account summary). A step there stops the run before anything is filled: with
   * "existing-account" where the run has done nothing yet, as the account was made before it; with
   * "submitted" once it has moved the sign-up on or typed its emailed code, which signed the new
   * account in (e.l.f.'s, on Shopify's accounts, after its code).
   */
  signedInAt?: RegExp;
  /** The site's own code boxes or bot checks, handed to the user like the global ones. */
  blockers?: SiteBlocker[];
  /**
   * Site actions at the start of every step, before the page is judged or filled, e.g. closing a
   * pop-up that comes back on each step. `scan` is the page as the step found it; it is read
   * again afterwards. It can run more than once on one page (after a hand-off), and on pages that
   * turn out to be results or a sign-in page, so check `scan` before typing anything.
   */
  beforePage?(ctx: AdapterContext, scan: PageScan): Promise<void>;
}

/** "review-before-submit": a YOLO run's prequalification, filled, that its final step's page kept it from submitting (submitDecision). */
export type FillOutcome = "final-step" | "results-page" | "unrecognized-page" | "submitted" | "existing-account" | "review-before-submit";

/** Buttons that mean "sign in or create an account", which only the user should do. */
const ACCOUNT_WALL = /continue with (google|apple|facebook|microsoft)|sign in with|^(sign|log) ?in$|create (an |your )?account/i;

/** Wording that means offers are showing. "If you're approved" and "see if you're..." are conditions, not results. */
export const DEFAULT_RESULTS_PAGE = /congratulations|(?<!\bif )you(['’]| a)re (pre-?)?(approved|qualified)|your offers? (is|are) (ready|below|here)|(choose|select) (a|your) card/i;

/**
 * Sign-ups only: wording that means the site knows the email already (Target's email step leads
 * to "Sign in to your account", Victoria's Secret's to "Choose Sign-in Method"), so there is no
 * account to create. Read only on pages without a
 * Next or create button: create forms often link "Already have an account? Sign in".
 */
const EXISTING_ACCOUNT = /\bsign in to your account\b|\bwelcome back\b|\bchoose (a |your )?sign-?in method\b|\baccount (with (this|that) e-?mail( address)? )?already exists\b|\be-?mail( address)? is already (registered|in use|taken)\b|\balready (have|has) an? (\w+ )?account with (this|that)\b/i;

/**
 * Sign-ups only: the site's reply to a Next click, or to the email typed into its final step,
 * that says the email has an account already (accountExists.ts, every site's wordings).
 */
const EXISTING_ACCOUNT_REPLY = EMAIL_HAS_ACCOUNT;

/**
 * Sign-ups only: how many clicks on a create button the site may answer by keeping its create page
 * showing (the button still there, at the same address) before the run fails rather than click it
 * again. Each try the run makes on its own past the first (the next saved password, a form drawn
 * anew filled again, a username the site suggests) is made once, but a form that a site draws anew
 * with each click, its boxes' ids new and empty (React's useId), reads as new each time.
 */
const CREATE_TRIES = 3;

/**
 * Sign-ups only: a message the site newly shows once its create button is clicked that says the
 * account was made, where its form stays showing (Bulk Reef Supply: "Thank you for registering
 * with Bulk Reef Supply.", AccuRadio: "Success! Sign up complete. Welcome!", Parking Access:
 * "Success! Your account has been created."). Read only in what the click added (newAlerts), never in the page's
 * own copy.
 */
const SAYS_MADE = /\bthank you for (registering|signing up|creating an account|joining)\b|\b(your )?account (has been|was) (successfully )?created\b|\baccount created successfully\b|\b(registration|sign[- ]?up) (was |is )?(successful|complete)\b|\bsuccessfully (registered|created (your|an) account)\b/i;

export interface PageField extends FieldInfo {
  pqId: string;
  /** Element to click for radios and checkboxes (the label when the input itself is hidden). */
  clickId: string;
  /** Radio group key; empty for other controls. */
  group: string;
  name: string;
  combobox: boolean;
  /** A dropdown built from ARIA roles rather than a <select>: options exist only once opened. */
  custom: boolean;
  /**
   * In a form that asks for an existing password (autocomplete="current-password") and shows
   * nothing only a create form asks for (a name, a second or new password, a terms box): a
   * sign-in form. Overstock shows its sign-in form beside the create-account one; a sign-up
   * leaves it be.
   */
  signIn: boolean;
  /** The <form> holding the control (its data-pq-id), or "" outside any form. */
  form: string;
  value: string;
  checked: boolean;
  required: boolean;
  options: Array<{ value: string; text: string }>;
  /**
   * A date drawn as spinbuttons for its month, day and year (MUI's date fields, React Aria's), in
   * the order the page shows them: each part is typed into its own. The field itself is their group.
   */
  segments?: Array<{ pqId: string; part: "month" | "day" | "year" }>;
  /**
   * A radio's other wordings, for an answer its label doesn't match: what its tile shows, its
   * aria-label, title, image text or value, and its label without a leading "Select" (Trupanion's
   * "Select Dog as your pet type").
   */
  alt?: string[];
  /**
   * One of a row of plain buttons or tiles that answer the question above them (a pet type's "Dog"
   * and "Cat", a coverage's cards), with no radio or ARIA markup: read as a radio group. Clicked only
   * where a question and one of its options fit the profile; never handed to the user.
   */
  tile?: boolean;
}

export interface PageScan {
  url: string;
  fields: PageField[];
  /**
   * Visible buttons, including disabled ones (many forms disable Next until the step is filled).
   * After them, `styled`: links and boxes drawn as buttons (a "Continue" that is a styled div or a
   * link to nowhere), which count for a step's own buttons but never as an account wall.
   */
  buttons: Array<{ pqId: string; text: string; disabled: boolean; form: string; styled?: boolean }>;
  text: string;
  signature: string;
  /** A modal pop-up outside the form the scan is kept to (StepRules.form, scopeTo) hides all of it. */
  covered: boolean;
}

/** A page's structure without any values, for turning real pages into test fixtures. */
export interface PageShape {
  page: number;
  url: string;
  fields: Array<{
    control: Control;
    inputType: string;
    label: string;
    question: string;
    name: string;
    required: boolean;
    combobox: boolean;
    options?: string[];
    matched: string | null;
  }>;
  buttons: string[];
}

/**
 * Page-side scan: tags each visible control with data-pq-id so it can be
 * addressed, and describes it. Handles native inputs, inputs hidden behind
 * styled labels, and ARIA radio/checkbox widgets.
 */
const SCAN = (form?: string, newPassword?: string) => `(() => {
  ${DEEP}
  // Without invisible joiners (Bank of America's consent label ends "terms.\\u2060 \\u2060*").
  const textOf = el => (el && el.innerText || "").replace(/[\\u200b-\\u200d\\u2060\\ufeff]/g, "").trim().replace(/\\s+/g, " ");
  const shown = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  const byIds = (el, ids) => (ids || "").split(/\\s+/).filter(Boolean).map(id => textOf(byId(el, id))).join(" ");
  const tag = el => (el.dataset.pqId ??= "pq" + Math.random().toString(36).slice(2, 10));
  // A copy a page made of a tagged element carries its tag (typeahead.js clones the breed box as
  // its hint once Pets Best's pet type is picked): every element sharing a tag is tagged anew.
  const tagged = new Map();
  for (const el of deepAll("[data-pq-id]")) {
    const twin = tagged.get(el.dataset.pqId);
    if (twin) { delete twin.dataset.pqId; delete el.dataset.pqId; } else tagged.set(el.dataset.pqId, el);
  }
  const isNative = el => el.matches("input, select, textarea");
  // Continental Finance's React forms point a label's "for" at the box's name, the box having
  // no id: a label naming no element by id names the box with that name. Not radios or
  // checkboxes, whose names a whole group shares.
  const forName = el => {
    if (el.id || !el.name || el.type === "radio" || el.type === "checkbox") return null;
    const label = el.getRootNode().querySelector('label[for="' + CSS.escape(el.name) + '"]');
    return label && !byId(label, el.name) ? label : null;
  };
  // Their radios are each followed by a label tied to nothing ("<input type=radio><label>Yes</label>").
  const nextLabel = el => {
    const next = el.nextElementSibling;
    return (el.type === "radio" || el.type === "checkbox") && next?.tagName === "LABEL" && !next.htmlFor && !next.querySelector("input, select, textarea") ? next : null;
  };
  const labelEl = el => (el.id && el.getRootNode().querySelector('label[for="' + CSS.escape(el.id) + '"]')) || el.closest("label") || forName(el) || nextLabel(el);
  // A label's own words, without the control it wraps: BigCommerce's Stencil wraps each list in its
  // label, whose text would otherwise run on through every option ("Country Afghanistan Albania ...").
  const VALUES = ${JSON.stringify(HOLDS_VALUE)};
  const labelText = (label, el) => {
    if (!label || !label.contains(el)) return textOf(label);
    const parts = [];
    const walk = node => {
      for (const c of node.childNodes) {
        if (c.nodeType === 3) parts.push(c.textContent);
        else if (c.nodeType === 1 && c !== el && !c.matches(VALUES)) {
          if (c.contains(el)) walk(c);
          else parts.push(c.innerText ?? "");
        }
      }
    };
    walk(label);
    return parts.join(" ").replace(/[\\u200b-\\u200d\\u2060\\ufeff]/g, "").trim().replace(/\\s+/g, " ");
  };
  // A box a widget keeps its value in, out of everyone's reach (aria-hidden and tabindex -1):
  // Base UI's and MUI's selects and date fields (Upstart, NFL), react-select's required box. The
  // widget beside it is the control; typing into the box only hands the focus to the widget.
  const isCarrier = el => el.tagName === "INPUT" && el.type !== "checkbox" && el.type !== "radio"
    && el.getAttribute("aria-hidden") === "true" && el.getAttribute("tabindex") === "-1";
  // A widget's carrier: just after it (Base UI's select, MUI's), or the one such box beside it.
  const carrierOf = el => {
    for (let s = el.nextElementSibling, i = 0; s && i < 3; s = s.nextElementSibling, i++) if (isCarrier(s)) return s;
    const beside = el.parentElement ? [...el.parentElement.children].filter(isCarrier) : [];
    return beside.length === 1 ? beside[0] : null;
  };
  // A button that opens a listbox is a dropdown (the ARIA "select-only combobox", e.g. Chase's).
  // Truist's are <input type="button" role="combobox">, showing the choice as their value.
  // So is a text box with no role of its own that opens a list of options it names (Cunard's
  // title: "Select title or start typing", aria-controls its listbox of Mr., Mrs. ...).
  const listboxInput = el => el.tagName === "INPUT" && el.type === "text" && !el.getAttribute("role") && el.getAttribute("aria-haspopup") === "listbox"
    && byId(el, el.getAttribute("aria-controls"))?.querySelector('[role="option"]');
  // So is a combobox box that takes no typing (react-select's when it isn't searchable, Figo's pet
  // type: readonly, inputmode none): clicked, it lists its options.
  const pickOnly = el => el.tagName === "INPUT" && el.getAttribute("role") === "combobox"
    && (el.readOnly || el.getAttribute("aria-readonly") === "true" || el.getAttribute("inputmode") === "none");
  const isDropdown = el => (el.getAttribute("role") === "combobox" && (!isNative(el) || el.type === "button")) || (el.tagName === "BUTTON" && el.getAttribute("aria-haspopup") === "listbox") || !!listboxInput(el) || pickOnly(el);
  // What such a box shows as its choice, beside it rather than in it (react-select's single value).
  const PLACEHOLDER = '[class*="placeholder" i], [data-placeholder]:not([data-placeholder="false"])';
  const shownBeside = el => [...(el.parentElement?.children ?? [])]
    .filter(c => c !== el && !c.matches(PLACEHOLDER) && !c.querySelector("input, select, textarea") && shown(c)).map(textOf).filter(Boolean).join(" ");
  // A dropdown can list its own value display among the elements naming it (Wells Fargo's names
  // its label and the chosen state): inside the dropdown, only <label> elements label it.
  const labelledBy = el => {
    const refs = (el.getAttribute("aria-labelledby") || "").split(/\\s+/).map(id => byId(el, id)).filter(Boolean);
    const outside = isDropdown(el) ? refs.filter(r => !el.contains(r) || r.tagName === "LABEL") : refs;
    return (outside.length ? outside : refs).map(textOf).join(" ");
  };
  // A checkbox whose label is empty (New Balance's terms box: an empty <label> draws the box, and
  // its wording sits beside it) reads the nearest surrounding text holding no other control.
  const besideText = el => {
    for (let box = el.parentElement, i = 0; box && i < 3; box = box.parentElement, i++) {
      const others = [...box.querySelectorAll("input, select, textarea, button, [role=checkbox], [role=radio], [role=switch]")]
        .some(c => c !== el && c.type !== "hidden");
      if (others) return "";
      const t = textOf(box);
      if (t) return t.slice(0, 400);
    }
    return "";
  };
  const labelOf = el => {
    // An ARIA radio/checkbox is labelled by its own text; a custom dropdown's text is its value.
    // Nor a slider's, which shows its figure (Radix's).
    const ownText = isNative(el) || isDropdown(el) || el.getAttribute("role") === "slider" ? "" : textOf(el);
    const parts = [ownText, labelText(labelEl(el), el), el.getAttribute("aria-label") || "", labelledBy(el)];
    // Truist's street box has no label element, only aria-placeholder="Street".
    const label = [...new Set(parts.filter(Boolean))].join(" ").trim() || (el.getAttribute("aria-placeholder") || "").trim();
    if (label) return label;
    if (controlOf(el) === "checkbox") return besideText(el);
    // A dropdown can carry its label inside its own button, tied to nothing (Fabletics' "How
    // did you hear about us?*"): the label nearest to it that belongs to no other control.
    if (isDropdown(el)) {
      for (let box = el, i = 0; box && i < 3; box = box.parentElement, i++) {
        const own = [...box.querySelectorAll("label")].find(l => !l.control && textOf(l));
        if (own) return textOf(own);
      }
    }
    return "";
  };
  // The box holding a row of like controls around el: the nearest one, up to three levels up,
  // holding others that pass like(), and no more than nine. Null where el stands alone.
  const rowOf = (el, like) => {
    for (let box = el.parentElement, i = 0; box && i < 3; box = box.parentElement, i++) {
      const peers = [...box.querySelectorAll("*")].filter(c => c !== el && like(c));
      if (peers.length) return peers.length <= 8 ? box : null;
    }
    return null;
  };
  // Toggle buttons side by side (aria-pressed), outside any radiogroup: one choice among them.
  const pressedRow = el => rowOf(el, c => c.hasAttribute("aria-pressed") && shown(c));
  const controlOf = el => {
    const role = el.getAttribute("role");
    if (el.tagName === "SELECT" || isDropdown(el)) return "select";
    if (role === "slider") return "text";
    if (el.type === "radio" || role === "radio" || (el.hasAttribute("aria-pressed") && (el.closest("[role=radiogroup]") || pressedRow(el)))) return "radio";
    if (el.type === "checkbox" || role === "checkbox" || role === "switch") return "checkbox";
    return "text";
  };
  const formOf = el => { const form = el.form || el.closest("form"); return form ? tag(form) : ""; };
  // A form asking for a saved password (autocomplete="current-password") is a sign-in form
  // (Overstock shows one beside its create form), unless it shows what only a create form asks
  // for: a name, a second or new password, a terms box, or a password to choose, or holds the box
  // the site names as its new password (StepRules.newPassword). Express, StubHub and Vivid Seats
  // mark their new password as a saved one, trivago its "Create password", and OwnID's widget
  // puts two such boxes in Michael Kors' create form.
  const CREATE_NAME = /^(given-name|family-name|additional-name|name)$/;
  const NAME_BOX = /first.?name|last.?name|given.?name|family.?name|^[fl]name$/i;
  const signInForms = new Map();
  const isSignInForm = form => {
    if (!form || !form.querySelector('input[autocomplete="current-password"]')) return false;
    if (${JSON.stringify(newPassword ?? "")} && form.querySelector(${JSON.stringify(newPassword ?? "")})) return false;
    if (signInForms.has(form)) return signInForms.get(form);
    const boxes = [...form.querySelectorAll("input")].filter(shown);
    const passwords = boxes.filter(el => el.type === "password");
    const create = passwords.length > 1 || passwords.some(el => el.autocomplete === "new-password" || /\\b(create|choose|new|set( up)?)\\b.{0,15}\\bpassword\\b/i.test(labelOf(el) + " " + el.placeholder))
      || boxes.some(el => el.type !== "password" && (CREATE_NAME.test(el.getAttribute("autocomplete") || "") || NAME_BOX.test(el.name) || NAME_BOX.test(el.id)))
      || [...form.querySelectorAll('input[type=checkbox], [role=checkbox]')].some(el => (shown(el) || shown(labelEl(el))) && /\\b(terms|conditions)\\b|\\bi (agree|accept)\\b/i.test(labelOf(el)));
    signInForms.set(form, !create);
    return !create;
  };
  const skipTypes = ["hidden", "submit", "button", "reset", "image", "file"];
  // An open modal dialog is all the user can reach, so only its fields and buttons count
  // (Sephora's sign-up opens over a page with a newsletter box of its own). Not an empty or
  // hidden one: Citi keeps a 1x1 aria-hidden "dialog" as a focus trap on every page. Nor one
  // parked off screen: H&M's cookie settings panel waits beside the page until it slides in. Nor
  // a button marked aria-modal, which only dialogs can be (Sally Beauty's newsletter teaser).
  const onScreen = r => r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
  // Nor a cookie banner that calls itself modal but holds no box to fill (OneTrust's bar along the
  // bottom of Raymour & Flanigan's page): the form beside it is the user's to reach.
  const consentBar = el => /onetrust|cookie|consent|truste|osano|didomi|cookiebot|usercentrics/i.test(el.id + " " + (typeof el.className === "string" ? el.className : ""))
    && !deepAll("input:not([type=checkbox]):not([type=radio]):not([type=hidden]), select, textarea", el).some(shown);
  const modal = deepAll("dialog, [aria-modal=true]")
    .filter(el => (el.matches(":modal") || el.getAttribute("aria-modal") === "true") && shown(el) && !consentBar(el)
      && !/^(button|link)$/.test(el.getAttribute("role") || "")
      && !el.closest("[aria-hidden=true]") && onScreen(el.getBoundingClientRect())
      && el.getBoundingClientRect().width >= 50 && el.getBoundingClientRect().height >= 50
      && deepAll("input, select, textarea, button, [role=button], [role=combobox]", el).some(shown))
    .at(-1);
  // The form an adapter names (StepRules.form) or scoped the page to (scopeTo): controls outside
  // it, such as a newsletter box whose button reads the same as the form's own, don't count.
  // Ignored while missing. No document element at all while a navigation is replacing the page.
  const scopeSel = ${form ? JSON.stringify(form) : "document.documentElement?.dataset.pqScope"};
  const scope = scopeSel ? deepAll(scopeSel).find(shown) : null;
  const reachable = el => (!modal || deepContains(modal, el)) && (!scope || deepContains(scope, el));
  // Toggle buttons in a radiogroup (Carvana's "simple-select" tiles) behave as radios.
  // A slider drawn without a native range input (Radix's) is one by its role.
  const all = deepAll("input, select, textarea, [role=radio], [role=checkbox], [role=switch], [role=combobox]:not(input), button[aria-haspopup=listbox], [aria-pressed], [role=slider]:not(input)")
    // A toggle button alone (a "show password" eye) is no field: only one of a row of them, or of a radiogroup.
    .filter(el => !el.hasAttribute("aria-pressed") || el.matches("input, select, textarea, [role=radio], [role=checkbox], [role=switch]") || !!el.closest("[role=radiogroup]") || !!pressedRow(el))
    // Only inputs: a <button> can be a dropdown or an ARIA radio, whatever its type.
    .filter(el => !(el.tagName === "INPUT" && skipTypes.includes(el.type) && !isDropdown(el)) && !el.disabled && el.getAttribute("aria-disabled") !== "true")
    .filter(el => !isCarrier(el))
    // An ARIA widget wrapping a native input is the same control. A hidden input inside only
    // carries its value to the form (Wells Fargo's consent checkbox): the widget is the control.
    .filter(el => isNative(el) || !el.querySelector("input:not([type=hidden])"))
    .filter(reachable);

  // A box lying under another one is out of a person's reach: Nordstrom's email-first sign-in
  // tucks a password box for password managers beneath its email box.
  const coveredByField = el => {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return false;
    const top = deepFromPoint(x, y);
    return !!top && top !== el && top.matches("input, select, textarea") && !deepContains(el, top);
  };
  // A radio's other wordings (PageField.alt): its tile's text, aria-label, title, image text and
  // value, and its label from its last "Select" or "Choose" on (Trupanion's "Are they a dog or
  // cat? Select Dog as your pet type" reads "Dog as your pet type").
  const fromVerb = t => /.*\\b(?:select|choose|pick)\\s+(\\S.*)$/i.exec(t)?.[1] ?? t;
  const altOf = (el, clickEl, label) => {
    const images = [clickEl, labelEl(el)].filter(Boolean).flatMap(b => [...b.querySelectorAll("img[alt]")].map(i => i.alt));
    const words = [fromVerb(label), clickEl !== el ? textOf(clickEl) : "", fromVerb(el.getAttribute("aria-label") || ""), el.getAttribute("title") || "", ...images,
      isNative(el) && /[a-z]{2}/i.test(el.value) && el.value.length <= 30 ? el.value.replace(/[_-]+/g, " ") : ""];
    const alt = [...new Set(words.map(w => w.trim()).filter(w => w && w !== label))];
    return alt.length ? { alt } : {};
  };
  const fields = [];
  for (const el of all) {
    const control = controlOf(el);
    const label = labelEl(el);
    const toggle = control === "radio" || control === "checkbox";
    if (!shown(el) && !(toggle && shown(label))) continue;
    if (control === "text" && coveredByField(el)) continue;
    const r = el.getBoundingClientRect();
    // A box that takes no typing can be drawn out of sight (react-select's, a pixel wide, shifted off
    // to the left): the control around it is what a person clicks.
    const opener = () => { for (let b = el.parentElement, i = 0; b && i < 4; b = b.parentElement, i++) { const br = b.getBoundingClientRect(); if (br.width >= 20 && br.height >= 16) return b; } return el; };
    // A box can have several labels, one only for screen readers (Trupanion's "Are they a dog or
    // cat?" beside its "Dog" card): the largest one showing is what a person clicks.
    const area = l => { const lr = l.getBoundingClientRect(); return lr.width * lr.height; };
    const card = toggle ? [...(el.labels ?? [])].filter(shown).sort((a, b) => area(b) - area(a))[0] || label : label;
    const clickEl = toggle && (r.width < 8 || r.height < 8 || !shown(el)) && shown(card) ? card : pickOnly(el) ? opener() : el;
    const rowBox = el.hasAttribute("aria-pressed") && !el.closest("[role=radiogroup]") ? pressedRow(el) : null;
    const groupEl = el.closest("[role=radiogroup]") || rowBox;
    const slider = !isNative(el) && el.getAttribute("role") === "slider";
    const named = labelOf(el);
    // A custom dropdown's carrier names it and says whether it is required (Upstart's "dobMonth").
    const carrier = control === "select" && !isNative(el) ? carrierOf(el) : null;
    fields.push({
      el, rowBox, pqId: tag(el), clickId: tag(clickEl), control, form: formOf(el),
      inputType: slider ? "range" : (el.type || "").toLowerCase(),
      label: named,
      group: control !== "radio" ? "" : (isNative(el) && el.name) ? "name:" + el.name : "grp:" + tag(groupEl || el.parentElement),
      name: el.name || carrier?.name || el.id || "",
      // Google's Places lookup (Truist's street) marks its box only with the class it adds.
      combobox: isNative(el) && !isDropdown(el) && (el.getAttribute("role") === "combobox" || el.hasAttribute("aria-autocomplete") || el.hasAttribute("list") || el.classList.contains("pac-target-input")),
      custom: control === "select" && el.tagName !== "SELECT",
      signIn: isSignInForm(el.closest("form")),
      // A custom dropdown shows its choice as text; a placeholder, prompt ("Choose One") or its own label means unanswered.
      // A box holding only a mask's symbols is empty (Continental Finance's amounts start as "$").
      // Base UI marks a dropdown showing its placeholder with data-placeholder, React Aria's with "true".
      value: pickOnly(el) ? shownBeside(el)
        : isNative(el) ? (toggle || !/[\\p{L}\\p{N}]/u.test(el.value) ? "" : el.value)
        : slider ? el.getAttribute("aria-valuenow") ?? ""
        : control === "select" && !el.matches(PLACEHOLDER) && !el.querySelector(PLACEHOLDER) ? textOf(el).replace(labelOf(el), "").trim().replace(/^(choose|select|please select)( one| an? option)?\\W*$/i, "") : "",
      checked: el.checked === true || el.getAttribute("aria-checked") === "true" || el.getAttribute("aria-pressed") === "true",
      // Or marked with the asterisk alone (Fabletics' "How did you hear about us?*").
      required: el.required || el.hasAttribute("required") || el.getAttribute("aria-required") === "true" || !!el.closest("[aria-required=true]")
        || !!carrier?.required || (control !== "radio" && /\\*$/.test(labelOf(el))),
      options: el.tagName === "SELECT" ? [...el.options].map(o => ({ value: o.value, text: o.text.trim() })) : [],
      ...(control === "radio" ? altOf(el, clickEl, named) : {}),
    });
  }

  // A date drawn as spinbuttons for its parts, not boxes (MUI's date fields, NFL's; React Aria's,
  // Landmark's): one field, whose parts are typed one by one (PageField.segments). A part is told
  // by its type, its name, its placeholder ("MM") or its range (1 to 12 is a month).
  const partOf = el => {
    const type = (el.dataset.type || "").toLowerCase();
    if (/^(month|day|year)$/.test(type)) return type;
    const named = /\\b(month|day|year)\\b/.exec(((el.getAttribute("aria-label") || "") + " " + el.id.replace(/[-_]/g, " ")).toLowerCase());
    if (named) return named[1];
    const hint = textOf(el).toLowerCase();
    if (/^m{1,2}$/.test(hint)) return "month";
    if (/^d{1,2}$/.test(hint)) return "day";
    if (/^y{2,4}$/.test(hint)) return "year";
    const max = Number(el.getAttribute("aria-valuemax"));
    return max === 12 ? "month" : max === 31 ? "day" : max >= 100 ? "year" : "";
  };
  const dates = new Map();
  for (const el of deepAll("[role=spinbutton]:not(input)").filter(el => shown(el) && reachable(el))) {
    const part = partOf(el);
    const box = el.closest("[role=group]") || el.parentElement?.parentElement;
    if (part && box) dates.set(box, [...(dates.get(box) || []), { el, part }]);
  }
  for (const [box, parts] of dates) {
    if (parts.length < 2 || new Set(parts.map(p => p.part)).size !== parts.length
      || parts.some(p => p.el.getAttribute("aria-disabled") === "true" || p.el.getAttribute("aria-readonly") === "true")) continue;
    const carrier = [...box.querySelectorAll("input"), ...(box.parentElement?.children ?? [])].find(isCarrier) || null;
    const carrierLabel = carrier?.id ? textOf(box.getRootNode().querySelector('label[for="' + CSS.escape(carrier.id) + '"]')) : "";
    const label = [...new Set([box.getAttribute("aria-label") || "", labelledBy(box), carrierLabel].filter(Boolean))].join(" ").trim();
    const nows = parts.map(p => p.el.getAttribute("aria-valuenow"));
    const field = {
      el: box, pqId: tag(box), clickId: tag(parts[0].el), control: "text", form: formOf(box), inputType: "text", label, group: "",
      name: carrier?.name || box.id || "", combobox: false, custom: false, signIn: false,
      // Its parts in order, as a person reads them: "05/14/1990".
      value: nows.every(n => /^\\d+$/.test(n || "")) ? nows.map((n, i) => n.padStart(parts[i].part === "year" ? 4 : 2, "0")).join("/") : "",
      checked: false,
      required: box.getAttribute("aria-required") === "true" || parts.some(p => p.el.getAttribute("aria-required") === "true") || !!carrier?.required || /\\*$/.test(label),
      options: [],
      segments: parts.map(p => ({ pqId: tag(p.el), part: p.part })),
    };
    // In its place among the page's fields, for those in the same document.
    const at = fields.findIndex(f => f.el.getRootNode() === box.getRootNode() && (box.compareDocumentPosition(f.el) & Node.DOCUMENT_POSITION_FOLLOWING));
    fields.splice(at === -1 ? fields.length : at, 0, field);
  }

  // A radio group's question: its legend or group label, else the nearest
  // surrounding text that says more than the option labels themselves.
  // A fieldset's own legend only: Mission Lane nests each question's fieldset in a section
  // fieldset, where the first legend inside belongs to the section's first question.
  const legendOf = el => el.closest("fieldset")?.querySelector(":scope > legend");
  const questionOf = members => {
    const first = members[0].el;
    // An empty legend says nothing (U.S. Bank's balance transfer question sits beside its fieldset).
    const legend = textOf(legendOf(first));
    if (legend) return legend;
    const groupEl = first.closest("[role=radiogroup]");
    const groupLabel = groupEl && (groupEl.getAttribute("aria-label") || byIds(groupEl, groupEl.getAttribute("aria-labelledby")));
    if (groupLabel) return groupLabel;
    let box = first.parentElement;
    while (box && !members.every(m => box.contains(m.el))) box = box.parentElement;
    const optionText = members.map(m => m.label).join(" ");
    const own = new Set(members.map(m => m.el));
    const hasForeignControls = el => [...el.querySelectorAll("input, select, textarea, [role=radio], [role=checkbox]")]
      .some(c => !own.has(c) && c.type !== "hidden");
    let inner = box;
    for (let i = 0; box && i < 5; i++, inner = box, box = box.parentElement) {
      if (hasForeignControls(box)) {
        // The box also holds other questions: use only the text just before this group.
        for (let sib = inner.previousElementSibling; sib; sib = sib.previousElementSibling) {
          if (hasForeignControls(sib) || sib.matches("input, select, textarea")) break;
          const t = textOf(sib);
          if (t) return t.slice(0, 400);
        }
        return "";
      }
      const t = textOf(box);
      if (t.length - optionText.length > 3) return t.slice(0, 400);
    }
    return "";
  };
  // Split date boxes labelled only "Month", "Day" and "Year" can share one label naming the
  // date, tied to none of them (Royal Caribbean's "Date of birth"): that label is their question.
  const DATE_PART = /^(month|day|year|mm|dd|yy|yyyy)$/i;
  const sharedLabelOf = el => {
    // Up through boxes holding the date's parts and nothing else (Zumiez nests its Month six
    // levels under "Birthday"): a box with more controls holds other questions' labels.
    for (let box = el.parentElement, i = 0; box && i < 6 && box.querySelectorAll("input:not([type=hidden]), select, textarea").length <= 3; box = box.parentElement, i++) {
      const orphan = [...box.querySelectorAll("label")].find(l => !l.control && !l.querySelector("input, select, textarea") && textOf(l));
      if (orphan) return textOf(orphan);
    }
    return "";
  };
  // A row's question (a row of tiles or toggles): the nearest text before it, up to four levels up,
  // stopping at another control or row, as a step with several questions lays each above its row.
  const rowQuestion = box => {
    for (let at = box, i = 0; at && i < 4; at = at.parentElement, i++) {
      for (let sib = at.previousElementSibling; sib; sib = sib.previousElementSibling) {
        if (sib.matches("input, select, textarea, button, [role=button]") || sib.querySelector("input:not([type=hidden]), select, textarea, button, [role=button], [aria-pressed]")) return "";
        const t = textOf(sib);
        if (t) return t.slice(0, 400);
      }
    }
    return "";
  };
  // Links and boxes drawn as buttons (PageScan.buttons' styled ones): a link to nowhere ("#",
  // javascript: or none), a box its site names a button, a call to action, a tile, card, option or
  // choice that the pointer clicks, or a label tied to no control, holding no control of its own
  // and few words. Not in a page's header, footer, navigation or menus, and only the outermost of a
  // nest saying the same.
  const NAV = "nav, header, footer, [role=navigation], [role=menu], [role=menubar], [role=tablist], [role=toolbar], [role=listbox], [role=option], [role=banner], [role=contentinfo]";
  const styledEls = (() => {
    const found = deepAll('a:not([href]), a[href^="#"], a[href^="javascript" i], [class*=btn i], [class*=button i], [class*=cta i], [class*=tile i], [class*=card i], [class*=option i], [class*=choice i], label')
      .filter(el => !el.hasAttribute("role") && !el.matches("button, input, select, textarea, option") && !(el.tagName === "LABEL" && (el.control || el.htmlFor))
        && !el.closest("button, [role=button], " + NAV)
        && !el.querySelector("button, [role=button], input, select, textarea, a[href]:not([href^='#']):not([href^='javascript' i])")
        && shown(el) && getComputedStyle(el).opacity !== "0" && reachable(el)
        && (el.tagName === "A" || getComputedStyle(el).cursor === "pointer"))
      .filter(el => { const t = textOf(el); return t.length > 0 && t.length <= 40; });
    const set = new Set(found);
    return found.filter(el => { for (let p = el.parentElement, i = 0; p && i < 3; p = p.parentElement, i++) if (set.has(p) && textOf(p) === textOf(el)) return false; return true; });
  })();
  // A row of plain buttons or tiles answering the question above them, with no radio or ARIA
  // markup (PageField.tile): two to nine side by side, each a few words that name no action, in a
  // box holding no other control, under a question. A button that submits its form is no tile.
  const ACTION = /^(next|continue|back|previous|prev|submit|done|finish|complete|close|cancel|ok|okay|skip|save|edit|remove|delete|add|sign|log|register|create|join|get|see|view|show|hide|start|begin|learn|read|more|less|details|help|apply|enroll|buy|bind|purchase|checkout|check|pay|search|find|go|menu|share|print|chat|call|e-?mail|copy|clear|reset|change|update|accept|decline|reject|agree|allow|manage|open|toggle|expand|collapse|play|pause|send|resend|verify|confirm|retry|upload|download|install|subscribe|follow|use|let'?s|claim|compare|calculate|request|review|explore|shop|choose|select|pick|try|unlock|activate|redeem|book|reserve|order|schedule|contact|discover|watch|listen|access|proceed|return|exit|leave|(pre-?)?qualify|quote|privacy|terms|cookie)\\b/i;
  const isTile = el => {
    if (el.disabled || el.getAttribute("aria-disabled") === "true" || isDropdown(el) || el.hasAttribute("aria-pressed") || el.hasAttribute("aria-haspopup") || el.hasAttribute("aria-expanded")) return false;
    if (el.tagName === "BUTTON" && (el.getAttribute("type") === "submit" || (!el.hasAttribute("type") && el.form))) return false;
    if (el.closest(NAV + ", [role=radiogroup]") || el.querySelector("input, select, textarea, button, a[href]")) return false;
    // A card's title is its first line: a few words ("Renters", "Under 1 year"), its fine print after.
    const t = textOf(el);
    const title = (el.innerText || "").trim().split(/\\n/)[0].trim();
    return shown(el) && reachable(el) && t.length > 0 && t.length <= 80 && title.split(/\\s+/).length <= 4 && !ACTION.test(t);
  };
  const tileEls = new Set([...deepAll("button, [role=button]").filter(el => !el.matches("input")), ...styledEls].filter(isTile));
  const tileRows = new Map();
  for (const el of tileEls) {
    const box = rowOf(el, c => tileEls.has(c));
    if (!box || deepAll("input:not([type=hidden]), select, textarea", box).some(shown)) continue;
    if (!tileRows.has(box)) tileRows.set(box, [...tileEls].filter(t => box.contains(t)));
  }
  const tileMarked = el => ["aria-checked", "aria-selected", "aria-current"].some(a => el.getAttribute(a) === "true")
    || /(^|[\\s_-])(active|selected|checked|is-selected|is-active|is-checked)($|[\\s_-])/i.test(typeof el.className === "string" ? el.className : "");
  for (const [box, members] of tileRows) {
    const texts = members.map(textOf);
    if (members.length < 2 || new Set(texts).size !== texts.length) continue;
    const question = rowQuestion(box);
    if (!question) continue;
    for (const [i, el] of members.entries()) {
      const field = {
        el, pqId: tag(el), clickId: tag(el), control: "radio", form: formOf(el), inputType: "button", label: texts[i], group: "tile:" + tag(box),
        name: "", combobox: false, custom: false, signIn: false, value: "", checked: tileMarked(el), required: false, options: [], tile: true, question,
      };
      const at = fields.findIndex(f => f.el.getRootNode() === el.getRootNode() && (el.compareDocumentPosition(f.el) & Node.DOCUMENT_POSITION_FOLLOWING));
      fields.splice(at === -1 ? fields.length : at, 0, field);
    }
  }

  const groups = new Map();
  for (const f of fields) if (f.group) groups.set(f.group, [...(groups.get(f.group) || []), f]);
  for (const f of fields) {
    // A date part's own heading before the fieldset's: Zumiez's Month, Day and Year sit under
    // "Birthday (must be 13yr or older)" inside a "Personal Information" fieldset.
    const legend = textOf(legendOf(f.el));
    f.question = f.tile ? f.question : f.group ? (f.rowBox && rowQuestion(f.rowBox)) || questionOf(groups.get(f.group)) : (DATE_PART.test(f.label) && sharedLabelOf(f.el)) || legend;
    f.haystack = [f.label, f.question, f.name, f.el.id, f.el.getAttribute("autocomplete"), f.el.placeholder]
      .filter(Boolean).join(" | ").toLowerCase();
  }
  // Only after every group's question is known: questionOf reads members' elements.
  const fieldEls = fields.map(f => f.el);
  for (const f of fields) { delete f.el; delete f.rowBox; }

  const buttons = deepAll("button, [role=button], input[type=submit], input[type=button]")
    // A dropdown is a field, and its text is the answer chosen. Not a see-through one: Levi's and
    // Ulta's sign-ups keep an invisible copy of their button ahead of the real one, for the Enter key.
    .filter(el => shown(el) && getComputedStyle(el).opacity !== "0" && !isDropdown(el) && reachable(el)
      && !(el.getAttribute("aria-hidden") === "true" && getComputedStyle(el).pointerEvents === "none"))
    .map(el => ({
      pqId: tag(el),
      // Web-component buttons (Chase's) repeat their text for screen readers: "Find my offers Find my offers".
      // A list item's value is a number (iprefer's <li role=button>): read as text.
      text: String(textOf(el) || el.value || el.getAttribute("aria-label") || "").trim().replace(/^(.+) \\1$/, "$1"),
      disabled: el.disabled || el.getAttribute("aria-disabled") === "true",
      form: formOf(el),
    }))
    .concat(styledEls.map(el => ({
      pqId: tag(el), text: textOf(el),
      disabled: el.getAttribute("aria-disabled") === "true" || /(^|[\\s_-])(disabled|is-disabled)($|[\\s_-])/i.test(typeof el.className === "string" ? el.className : ""),
      form: formOf(el), styled: true,
    })));
  const signature = location.pathname + "#" + fields.map(f => f.control + ":" + f.haystack).join("||");
  // An open dialog is what the user sees: the page behind it (Carvana's Financing page, whose
  // copy says "you're pre-qualified!") doesn't tell where the form is. Not a non-modal one the
  // form lies outside of, which covers nothing: Michaels' cookie notice is a role=dialog bar
  // along the bottom, and the page's own messages ("This email address is already associated
  // with an account.") are what tell.
  const isModal = el => el.matches(":modal") || el.getAttribute("aria-modal") === "true";
  const dialog = deepAll('dialog[open], [role=dialog], [aria-modal=true]')
    .filter(el => shown(el) && !consentBar(el) && onScreen(el.getBoundingClientRect()) && (isModal(el) || fieldEls.every(f => deepContains(el, f))))
    .at(-1);
  // No body yet while a navigation is replacing the page (U.S. Bank's card page opening its application).
  const text = dialog ? dialog.innerText : document.body?.innerText ?? "";
  // A modal outside the form leaves nothing of it reachable (Morphe's Klaviyo offer pop-up).
  const covered = !!modal && !!scope && !deepContains(modal, scope) && !deepContains(scope, modal);
  return { url: location.origin + location.pathname, fields, buttons, text, signature, covered };
})()`;

/** `newPassword`: StepRules.newPassword, which only tells sign-in forms (PageField.signIn) apart. */
export function scanPage(cdp: Cdp, form?: string, newPassword?: string): Promise<PageScan> {
  return cdp.evaluate<PageScan>(SCAN(form, newPassword));
}

/**
 * Limits what scans see to the first visible element matching `selector`, for pages whose
 * other forms ask the same things (Zumiez's footer newsletter has its own email box and a
 * "SIGN UP" button like the account form's). Lasts until the page navigates.
 */
export async function scopeTo(cdp: Cdp, selector: string): Promise<void> {
  await cdp.waitFor(selector);
  await cdp.evaluate(`void (document.documentElement.dataset.pqScope = ${JSON.stringify(selector)})`);
}

/**
 * Waits until the page differs from `previous` (if given) and has finished
 * rendering: its fields unchanged across consecutive checks, and some field or
 * button showing. A page with neither is still loading (a spinner, an email
 * lookup in flight, a slow render), however steady. Returns false if it never
 * moved off `previous`.
 */
export async function waitForSettledPage(cdp: Cdp, previous: string | null, timeoutMs = 15_000, form?: string): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  let last = previous ?? (await scanPage(cdp, form)).signature;
  let stableFor = 0;
  while (Date.now() < deadline) {
    await cdp.sleep(250);
    const scan = await scanPage(cdp, form);
    const current = scan.signature;
    stableFor = current === last ? stableFor + 1 : 0;
    last = current;
    if (current !== previous && stableFor >= 3 && (scan.fields.length || scan.buttons.length)) return true;
  }
  return last !== previous;
}

/** A click on a create or Next button, as waitForAnswer reads the site's answer to it. */
interface Click {
  /** When it was sent, in ms. */
  at: number;
  /** The alerts the page showed before it (alertsNow). */
  alerts: readonly string[];
}

/**
 * After a click on a create or Next button on the page `before`: waits as waitForSettledPage
 * does, up to 15 s, for the page to move off it and settle, but ends as soon as the site has
 * answered on the page itself, where a page that stays put once took the whole 15 s. That is: no
 * request of the site's on its way (AdapterContext.sending), the page unchanged for three reads,
 * and the site's say read (answeredInPlace). A page on its way to another document is never read
 * as staying put: a read waits for the new document. Returns whether the page moved off `before`.
 */
async function waitForAnswer(ctx: AdapterContext, before: PageScan, click: Click, says: (text: string) => boolean, form?: string): Promise<boolean> {
  const deadline = Date.now() + 15_000;
  let last = before;
  let stableFor = 0;
  let quietFor = 0;
  while (Date.now() < deadline) {
    await ctx.cdp.sleep(250);
    const scan = await scanPage(ctx.cdp, form);
    stableFor = scan.signature === last.signature ? stableFor + 1 : 0;
    quietFor = scan.signature === last.signature && scan.text === last.text ? quietFor + 1 : 0;
    last = scan;
    if (scan.signature !== before.signature) {
      if (stableFor >= 3 && (scan.fields.length || scan.buttons.length)) return true;
    } else if (quietFor >= 3 && !ctx.sending?.() && (await answeredInPlace(ctx, scan, click, says))) {
      return false;
    }
  }
  return last.signature !== before.signature;
}

/**
 * Whether the site has answered a click (`click`) on the page `scan` itself: an alert it newly
 * shows, a reply to a request it sent since then that reports a failure, or words that it has an
 * account already (`says`). A reply that reports nothing wrong isn't one: its page can still move on.
 */
async function answeredInPlace(ctx: AdapterContext, scan: PageScan, click: Click, says: (text: string) => boolean): Promise<boolean> {
  if (says(scan.text)) return true;
  if ((await alertsNow(ctx)).some((alert) => !click.alerts.includes(alert))) return true;
  const replies = ctx.replies ? await ctx.replies(click.at).catch(() => []) : [];
  return replies.some((r) => !["GET", "HEAD", "OPTIONS"].includes(r.method) && (!!r.said || r.status >= 400));
}

/**
 * After a step moves to a new address, waits for the previous step's fields to leave the page.
 * U.S. Bank's app keeps its previous step on screen for a moment while the next one renders,
 * long enough to look settled, and the run then filled both. Pages that reveal more questions
 * at the same address (Discover) keep the earlier ones, so only a new address waits.
 */
async function waitForPreviousStepGone(cdp: Cdp, before: PageScan, timeoutMs = 5000, form?: string): Promise<void> {
  const old = new Set(before.fields.map((f) => f.pqId));
  const deadline = Date.now() + timeoutMs;
  let scan = await scanPage(cdp, form);
  if (scan.url === before.url || !scan.fields.some((f) => old.has(f.pqId))) return;
  while (Date.now() < deadline && scan.fields.some((f) => old.has(f.pqId))) {
    await cdp.sleep(250);
    scan = await scanPage(cdp, form);
  }
  await waitForSettledPage(cdp, null, 4000, form);
}

const sel = (pqId: string) => `[data-pq-id="${pqId}"]`;

/**
 * Page-side: the close button of a banner or pop-up covering `selector`'s centre (a cookie banner
 * fixed to the bottom of the window over Calphalon's create button, Aeropostale's spin-the-wheel
 * offer), tagged with a data-pq-id, or null. The cover is the fixed or sticky box around what
 * sits there, outside the element; its close button reads "Close", "Dismiss", "No thanks" or a
 * cross, by its text, label, title or class. Nothing that accepts or agrees is ever picked, and
 * no cover holding more than one box, or a password box: that is a form (Costa's sign-up dialog
 * over its page's search box), not an offer.
 */
const COVER_CLOSE = (selector: string, keep: readonly RegExp[] = []) => `(() => {
  ${DEEP}
  const words = c => [c.innerText, c.getAttribute("aria-label"), c.getAttribute("title"), typeof c.className === "string" ? c.className : ""].filter(Boolean).join(" ").trim();
  const closerOf = el => {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return null;
    const top = deepFromPoint(x, y);
    if (!top || deepContains(el, top) || deepContains(top, el) || top.closest("label")?.control === el) return null;
    let cover = top;
    while (cover && cover !== document.body && !["fixed", "sticky"].includes(getComputedStyle(cover).position)) cover = cover.parentElement || cover.getRootNode().host;
    if (!cover || cover === document.body || deepContains(cover, el)) return null;
    // Only what reads as a pop-up or a banner: a dialog, or a box its site names so (never a
    // sticky header that a scrolled box slides under).
    const named = n => [n.id, typeof n.className === "string" ? n.className : "", n.getAttribute("role"), n.getAttribute("aria-modal") === "true" ? "modal" : ""].join(" ");
    const POPUP = /modal|popup|pop-up|overlay|dialog|lightbox|cookie|consent|onetrust|banner|offer|newsletter|klaviyo|attentive|bx-|ltkpopup|wheel|interstitial/i;
    const popup = (n) => POPUP.test(named(n)) || n.tagName === "DIALOG";
    let isPopup = false;
    for (let n = cover; n && n !== document.body && !isPopup; n = n.parentElement) isPopup = popup(n);
    if (!isPopup && !deepAll("*", cover).slice(0, 50).some(popup)) return null;
    // Never a dialog holding a form of its own (a sign-up in a modal, over the page's other
    // boxes): an offer asks for an email at most.
    const boxes = deepAll("input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea", cover).filter(b => b.getClientRects().length > 0);
    if (boxes.length > 1 || boxes.some(b => b.type === "password")) return null;
    // Nor one holding a button the run's own steps take (Sephora's sign-up dialog, an email box and
    // its "Continue"): that is the form.
    const keep = ${JSON.stringify(keep.map((re) => [re.source, re.flags]))}.map(([s, f]) => new RegExp(s, f));
    const buttonText = b => String(b.innerText || b.value || b.getAttribute("aria-label") || "").trim();
    if (keep.length && deepAll("button, [role=button], input[type=submit]", cover).some(b => b.getClientRects().length > 0 && keep.some(re => re.test(buttonText(b))))) return null;
    const controls = deepAll("button, a, [role=button], [aria-label], [class*=close i]", cover).filter(c => c.getClientRects().length > 0);
    const closer = controls.find(c => { const w = words(c); return /^(close|dismiss|no|no,? thanks|not now|maybe later|skip|x|×|✕|✖)$|\\bclose\\b|\\bdismiss\\b/i.test(w) && !/accept|agree|allow|sign ?up|subscribe|spin|submit/i.test(c.innerText || ""); });
    if (closer) return closer;
    // A cookie notice with no way to close it but its answer (Rooms To Go's "OK" and "Cookie
    // Settings"): declined where it offers that (TrustArc's "Required Only"), else acknowledged, as
    // using the site agrees to it (Venetian's TrustArc bar: "CONTINUE TO SITE").
    if (!/cookie/i.test(cover.innerText || "")) return null;
    const said = c => String(c.innerText || c.value || "").trim();
    return controls.find(c => /^(reject|decline)( all)?( cookies)?$|^(only )?(necessary|essential|required)( cookies)?( only)?$/i.test(said(c)))
      ?? controls.find(c => /^(ok|okay|got it|i understand|understood|continue|continue to (the )?(web)?site)$/i.test(said(c)));
  };
  for (const el of deepAll(${JSON.stringify(selector)}).filter(e => e.getClientRects().length > 0)) {
    const closer = closerOf(el);
    if (!closer) continue;
    closer.dataset.pqId ??= "pq" + Math.random().toString(36).slice(2, 10);
    return closer.dataset.pqId;
  }
  return null;
})()`;

/**
 * Closes a pop-up or banner laid over the form's boxes (Bloomingdale's "Get 15% off" email
 * offer, over its create form) by its close button (see COVER_CLOSE). Returns whether one was
 * closed.
 */
async function closeCover(ctx: AdapterContext, form?: string, keep: readonly RegExp[] = []): Promise<boolean> {
  const within = form ? [`${form} input:not([type=hidden])`, `${form} select`, `${form} textarea`] : ["input:not([type=hidden])", "select", "textarea"];
  const closer = await ctx.cdp.evaluate<string | null>(COVER_CLOSE(within.join(", "), keep));
  if (!closer) return false;
  await ctx.cdp.click(sel(closer));
  ctx.log(msg("Closed a pop-up covering the form"));
  await ctx.cdp.sleep(1000);
  return true;
}

/** Names of the boxes a bot check draws itself in: never hidden, nor clicked past (PerimeterX's #px-captcha, Aerin's). */
const CAPTCHA_NAMES = /captcha|perimeterx|\bpx-|recaptcha|turnstile|challenge|arkose|funcaptcha|datadome/i;

/**
 * Page-side: hides what covers `selector`'s centre, where nothing closes it (COVER_CLOSE): an ad's
 * frame laid over it (Memphis Flyer's), or the fixed or sticky pop-up or banner around what sits
 * there (San Diego Reader's ad pop-up, SharkNinja's Exponea banner), made unseen and unclickable.
 * Returns what it hid, by tag, id and class, "captcha" for a bot check's box, which is never
 * hidden, or null where nothing it could hide covers it.
 */
const HIDE_COVER = (selector: string) => `(() => {
  ${DEEP}
  const el = deepAll(${JSON.stringify(selector)}).filter(e => e.getClientRects().length > 0)[0];
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return null;
  const top = deepFromPoint(x, y);
  if (!top || deepContains(el, top) || deepContains(top, el) || top.closest("label")?.control === el) return null;
  const CAPTCHA = new RegExp(${JSON.stringify(CAPTCHA_NAMES.source)}, ${JSON.stringify(CAPTCHA_NAMES.flags)});
  const named = n => [n.id, typeof n.className === "string" ? n.className : "", n.getAttribute("src"), n.getAttribute("title"), n.getAttribute("name")].filter(Boolean).join(" ");
  for (let n = top; n && n !== document.body; n = n.parentElement || n.getRootNode().host) if (CAPTCHA.test(named(n))) return "captcha";
  let cover = top;
  while (cover && cover !== document.body && cover !== document.documentElement && !["fixed", "sticky"].includes(getComputedStyle(cover).position)) cover = cover.parentElement || cover.getRootNode().host;
  // Not fixed: only a frame laid over it (an ad's), never the page's own boxes.
  if (!cover || cover === document.body || cover === document.documentElement) cover = top.tagName === "IFRAME" ? top : null;
  if (!cover || deepContains(cover, el)) return null;
  if (deepAll("iframe, div", cover).slice(0, 200).some(n => CAPTCHA.test(named(n)))) return "captcha";
  cover.style.setProperty("visibility", "hidden", "important");
  cover.style.setProperty("pointer-events", "none", "important");
  cover.dataset.pqHidden = "1";
  return [cover.tagName.toLowerCase(), cover.id && "#" + cover.id, typeof cover.className === "string" && cover.className.trim() && "." + cover.className.trim().split(/\\s+/).slice(0, 2).join(".")].filter(Boolean).join("").slice(0, 80);
})()`;

/** Page-side: clicks `selector`'s first visible element by script, as a last resort (clickPastCovers). Whether there was one. */
const SCRIPT_CLICK = (selector: string) => `(() => {
  ${DEEP}
  const el = deepAll(${JSON.stringify(selector)}).filter(e => e.getClientRects().length > 0)[0];
  if (!el) return false;
  el.click();
  return true;
})()`;

/** Whether `err` is a click that landed on something else (Cdp.click's "off screen or covered"). */
const coveredClick = (err: unknown): err is Error => err instanceof Error && /off screen or covered/.test(err.message);

/** How clickPastCovers got its click through: past a cover it closed, one it hid, by script, or none in the way. */
export type PastCover = "closed" | "hidden" | "script" | false;

/**
 * Clicks `selector`; where a banner or pop-up covers it, closes that first (see COVER_CLOSE) and
 * clicks again. Where nothing closes what covers it, hides it (an ad's frame, a pop-up or banner:
 * HIDE_COVER) and clicks again, and where it is covered still, clicks it by script. Never past a
 * bot check's box (CAPTCHA_NAMES): that click fails as covered. Returns how it got through. For
 * the run's own buttons and links: a form's Next and create buttons, and the links and buttons
 * sites click to reach their forms (Samsung's, Sally Beauty's, Rooms To Go's, under a cookie
 * banner or an offer).
 */
export async function clickPastCovers(cdp: Cdp, selector: string, timeoutMs?: number): Promise<PastCover> {
  try {
    await cdp.click(selector, timeoutMs);
    return false;
  } catch (err) {
    if (!coveredClick(err)) throw err;
    // Attentive's offer frame (La-Z-Boy's, over its create button) closes on Escape, as for a person.
    if (await cdp.evaluate<boolean>(`(() => { const f = document.querySelector("iframe#attentive_creative"); if (!f || f.getBoundingClientRect().width <= 50) return false; f.focus(); return true; })()`)) {
      await cdp.press("Escape");
      await cdp.sleep(1500);
      await cdp.click(selector);
      return "closed";
    }
    let covered: Error = err;
    const closer = await cdp.evaluate<string | null>(COVER_CLOSE(selector));
    if (closer) {
      await cdp.click(sel(closer));
      await cdp.sleep(1000);
      try {
        await cdp.click(selector);
        return "closed";
      } catch (again) {
        if (!coveredClick(again)) throw again;
        covered = again;
      }
    }
    const hidden = await cdp.evaluate<string | null>(HIDE_COVER(selector));
    if (hidden === "captcha") throw covered;
    if (hidden) {
      await cdp.sleep(300);
      try {
        await cdp.click(selector);
        return "hidden";
      } catch (again) {
        if (!coveredClick(again)) throw again;
      }
    }
    // Nothing a person could close covers it (a box that keeps the focus, Staples'): a script click.
    if ((await cdp.evaluate<string | null>(HIDE_COVER(selector))) === "captcha" || !(await cdp.evaluate<boolean>(SCRIPT_CLICK(selector)))) throw covered;
    return "script";
  }
}

/** clickPastCovers, saying how it got past a cover. */
async function clickPastCover(ctx: AdapterContext, selector: string): Promise<void> {
  const past = await clickPastCovers(ctx.cdp, selector);
  if (past === "closed") ctx.log(msg("Closed a banner covering the form's button"));
  else if (past === "hidden") ctx.log(msg("Hid an ad or banner covering the form's button that had no way to close it"));
  else if (past === "script") ctx.log(msg("Clicked the form's button by script, as something kept covering it"));
}
/** Page-side expression for the first element matching `selector`, inside shadow roots too. */
const query = (selector: string) => `(() => { ${DEEP} return deepOne(${JSON.stringify(selector)}); })()`;
const digits = (s: string) => s.replace(/\D/g, "");

/** True when the field already holds what we would type (sites reformat, so compare loosely). */
function alreadyFilled(value: string, want: string): boolean {
  if (!value) return want === "";
  // A phone box that shows the US country code before the number (American Eagle's reads
  // "+1 (555) 555-5555" once 10 digits are typed, Benefit's "+15555555555") holds the number typed.
  if (/\d/.test(want) && !/[a-z]/i.test(want)) return digits(value) === digits(want) || (/^\s*\+1/.test(value) && digits(want).length === 10 && digits(value) === "1" + digits(want));
  // Lookup fields expand what was typed ("1 Main St" becomes "1 Main St, Seattle, WA 98101").
  return value.trim().toLowerCase().startsWith(want.trim().toLowerCase());
}

/** Whether an answer is the saved account password, which goes in only exactly as saved. */
function isSavedPassword(ctx: AdapterContext, text: string): boolean {
  return ctx.profile.accountPassword !== "" && text === ctx.profile.accountPassword;
}

/**
 * Whether a secure field shows what was typed, hidden: every character it shows is a mask or
 * matches the one typed there, separators aside. Chase's SSN reads "•••-••-••••", Mission
 * Lane's "***-**-6789" and Carnival's email "j•••e@example.com".
 */
function masksTyped(shown: string, want: string): boolean {
  const mask = /[•●∙·*]/;
  const chars = (s: string) => [...s].filter((c) => mask.test(c) || /[a-z0-9]/i.test(c));
  const seen = chars(shown);
  const typed = chars(want);
  return seen.some((c) => mask.test(c)) && seen.length === typed.length
    && seen.every((c, i) => mask.test(c) || c.toLowerCase() === typed[i]?.toLowerCase());
}

/** Whether an element matching `selector` shows, inside shadow roots too. */
function isShown(cdp: Cdp, selector: string): Promise<boolean> {
  return cdp.evaluate<boolean>(`(() => { ${DEEP} return deepAll(${JSON.stringify(selector)}).some(el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden"); })()`);
}

function isChecked(cdp: Cdp, pqId: string): Promise<boolean> {
  return cdp.evaluate<boolean>(`(el => el.checked === true || el.getAttribute("aria-checked") === "true" || el.getAttribute("aria-pressed") === "true")(${query(sel(pqId))})`);
}

/**
 * Clicks a choice tile (PageField.tile) unless it shows chosen already. Chosen once it says so
 * (aria-checked, aria-selected or aria-current, or a class such as "selected" or "active"), or it
 * has left the page (a tile that moves the step on), or neither it nor any tile beside it ever says
 * which is chosen, so its click is all there is to go by.
 */
async function chooseTile(ctx: AdapterContext, tile: PageField, row: readonly PageField[]): Promise<boolean> {
  const { cdp } = ctx;
  const peers = row.filter((f) => f.pqId !== tile.pqId).map((f) => sel(f.pqId));
  const state = `(() => {
    ${DEEP}
    const el = deepOne(${JSON.stringify(sel(tile.pqId))});
    if (!el || el.getClientRects().length === 0) return "gone";
    const marked = n => ["aria-checked", "aria-selected", "aria-current", "aria-pressed"].some(a => n.getAttribute(a) === "true")
      || /(^|[\\s_-])(active|selected|checked|is-selected|is-active|is-checked)($|[\\s_-])/i.test(typeof n.className === "string" ? n.className : "");
    if (marked(el)) return "chosen";
    return ${JSON.stringify(peers)}.map(s => deepOne(s)).filter(Boolean).some(marked) ? "other" : "unmarked";
  })()`;
  if (tile.checked && (await cdp.evaluate<string>(state)) === "chosen") return true;
  await clickPastCovers(cdp, sel(tile.clickId));
  await cdp.sleep(300);
  const now = await cdp.evaluate<string>(state);
  return now !== "other";
}

/** A box labelled only as one part of a date. */
const DATE_PART_BOX = /^(day|month|year|dd|mm|yy|yyyy)$/i;

/** Standard ways to write a number of a given length: 9 digits as an SSN, 10 as a US phone. */
const FORMATS: Record<number, Array<(d: string) => string>> = {
  9: [(d) => `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}`],
  10: [(d) => `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`, (d) => `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`],
};

/**
 * Whether the site marks the field invalid shortly after it was filled and left: aria-invalid, or
 * the state attribute of Kohl's web-component boxes, which keeps an error from the moment the box
 * was emptied when the text is then inserted rather than typed.
 */
async function siteFlagsInvalid(cdp: Cdp, pqId: string): Promise<boolean> {
  const flagged = `(el => el?.getAttribute("aria-invalid") === "true" || el?.getAttribute("state") === "error")(${query(sel(pqId))})`;
  await cdp.sleep(250);
  // A site's check can lag behind what was typed, more so under load (Staples' password stays
  // flagged for a while once it is right): a flag counts once it has held for a second and a half.
  const deadline = Date.now() + 1500;
  while (await cdp.evaluate<boolean>(flagged)) {
    if (Date.now() > deadline) return true;
    await cdp.sleep(250);
  }
  return false;
}

function readValue(cdp: Cdp, pqId: string): Promise<string> {
  return cdp.evaluate<string>(`${query(sel(pqId))}.value`);
}

/**
 * A select's options, waiting a few seconds for a list the site fills in after the page shows
 * (Bank of America's State, now and then, has only "Select one" at first).
 */
async function selectOptions(cdp: Cdp, field: PageField, timeoutMs = 5000): Promise<PageField["options"]> {
  const deadline = Date.now() + timeoutMs;
  // Read afresh: a list can be rebuilt after the page was scanned (Sally Beauty's birthday Day,
  // once the Month is picked), and a value from the old list is then no longer there.
  const read = () => cdp.evaluate<PageField["options"]>(`[...(${query(sel(field.pqId))}?.options ?? [])].map(o => ({ value: o.value, text: o.text.trim() }))`);
  let options = await read();
  while (!options.some((o) => o.value !== "") && Date.now() < deadline) {
    await cdp.sleep(250);
    options = await read();
  }
  return options;
}

async function applyAnswer(ctx: AdapterContext, field: PageField, all: PageField[], answer: Answer): Promise<boolean> {
  const { cdp } = ctx;
  switch (answer.kind) {
    case "leave":
      return true;
    case "check":
    case "uncheck": {
      if (field.control !== "checkbox") return false;
      const want = answer.kind === "check";
      // As the box is now: the site can tick one itself after the scan (Carnival's emails box,
      // once a country is chosen).
      if ((await isChecked(cdp, field.pqId)) === want) return true;
      await cdp.click(sel(field.clickId));
      if ((await isChecked(cdp, field.pqId)) === want) return true;
      // A click can miss while the page is still re-laying itself out after the last answer
      // (Royal Caribbean's terms box, now and then): once it has settled, click it once more.
      await cdp.sleep(500);
      if ((await isChecked(cdp, field.pqId)) === want) return true;
      await cdp.click(sel(field.clickId));
      return (await isChecked(cdp, field.pqId)) === want;
    }
    case "text": {
      if (field.segments?.length) return typeDateParts(ctx, field, answer.text);
      if (field.inputType === "range") return slideTo(ctx, field, answer.text);
      if (field.custom) return pickCustomOption(ctx, field, (t) => t.toLowerCase() === answer.text.toLowerCase());
      if (field.control === "select") {
        const want = answer.text.toLowerCase();
        const option = (await selectOptions(cdp, field)).find((o) => o.value.toLowerCase() === want || o.text.toLowerCase() === want);
        if (!option) return false;
        return field.value === option.value || chooseNative(ctx, field, option);
      }
      if (field.control !== "text") return false;
      // The saved password goes in exactly as saved or not at all: never as the site reshapes it
      // (cut short, a case changed) nor as its digits alone, which would make the account's
      // password one the user never chose. It is never a lookup's either.
      const password = isSavedPassword(ctx, answer.text);
      // A username is the user's chosen name: typed as it is or not at all, never as its digits.
      const exact = password || (ctx.profile.username !== "" && answer.text === ctx.profile.username);
      if (password ? field.value === answer.text : alreadyFilled(field.value, answer.text)) return true;
      // A date box is never a lookup, though Kohl's birthday box is marked as one.
      if (field.combobox && field.inputType !== "date" && !password) {
        for (const typed of [answer.text, ...(answer.also ?? [])]) {
          if (await pickSuggestion(ctx, field, typed, answer.pick ?? [])) return true;
        }
        return false;
      }
      // A date box's parts follow the browser's locale, so typed digits land in the wrong parts
      // (Converse's date of birth): it takes the date as a date picker gives it.
      if (field.inputType === "date" && /^\d{4}-\d{2}-\d{2}$/.test(answer.text)) {
        await cdp.evaluate(`(el => {
          el.focus();
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, ${JSON.stringify(answer.text)});
          el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
          el.dispatchEvent(new Event("change", { bubbles: true }));
          el.blur();
        })(${query(sel(field.pqId))})`);
        if ((await readValue(cdp, field.pqId)) === answer.text && !(await siteFlagsInvalid(cdp, field.pqId))) return true;
      }
      // Masked fields (dates, phones, SSNs) often refuse pasted text, or add their own
      // separators, so fall back to real key presses, then to the digits alone.
      const attempts: Array<{ text: string; keyByKey: boolean; keyDelayMs?: number }> = [{ text: answer.text, keyByKey: false }, { text: answer.text, keyByKey: true }];
      // A phone box's mask can show pasted digits yet keep only what it saw typed, and the site
      // then calls the number invalid once the form is sent (Caesars', Michaels'): key presses
      // first, and slower ones after, for a mask that drops keys typed too fast (Teva's).
      if (field.inputType === "tel") attempts.reverse();
      attempts.push({ text: answer.text, keyByKey: true, keyDelayMs: 150 });
      if (!exact && /\d/.test(answer.text) && /[^\d]/.test(answer.text)) attempts.push({ text: digits(answer.text), keyByKey: true });
      for (const formatted of exact ? [] : FORMATS[answer.text.length] ?? []) {
        if (/^\d+$/.test(answer.text)) attempts.push({ text: formatted(answer.text), keyByKey: true });
      }
      // A field with room for more characters than the bare digits expects separators
      // (Home Depot's SSN allows 11, for 123-45-6789): bare digits there aren't done. Only for
      // numbers that have a separated form: Bank of America's ZIP allows 10 for ZIP+4,
      // Synchrony's income box 7 digits. Unless the separators typed are dropped too: Kohl's
      // mobile box allows 14 and keeps only the digits of "(555) 555-5555". Not a phone number's 10
      // digits: phone boxes with room to spare take the bare digits, and some refuse any other form
      // (JetBlue's "Use only numbers 0-9", Caesars' "not more than 12 digits"); one that wants
      // separators puts them in itself as the digits are typed, or flags the bare digits.
      const maxLength = await cdp.evaluate<number>(`${query(sel(field.pqId))}?.maxLength ?? -1`);
      const wantsSeparators = /^\d+$/.test(answer.text) && answer.text.length !== 10 && !!FORMATS[answer.text.length] && maxLength > answer.text.length;
      // A box the site flags invalid while it is still empty (Raymour & Flanigan's names and email,
      // until the whole form is in, O'Reilly's phone) says nothing about what is typed into it: one
      // showing it, in the site's own format, is filled, as a date's parts are.
      const flaggedEmpty = !field.value && (await cdp.evaluate<boolean>(`(el => el?.getAttribute("aria-invalid") === "true")(${query(sel(field.pqId))})`));
      let shown = "";
      for (const attempt of attempts) {
        await cdp.fill(sel(field.pqId), attempt.text, { keyByKey: attempt.keyByKey, keyDelayMs: attempt.keyDelayMs });
        shown = await readValue(cdp, field.pqId);
        if (password ? shown !== answer.text : !alreadyFilled(shown, answer.text) && !masksTyped(shown, answer.text)) continue;
        if (wantsSeparators && /^\d+$/.test(shown) && /^\d+$/.test(attempt.text)) continue;
        // A masked field can show the digits yet not register them: the site then flags it
        // invalid once we leave it, so that counts as a failed attempt.
        if (!(await siteFlagsInvalid(cdp, field.pqId))) return true;
        // Except a box for one part of a date, which can stay flagged until the whole date is in
        // (United's Day until its Year is typed, Samsung's Day and Year): showing exactly what was
        // typed, it is filled. The site judges the date once every part is.
        if (DATE_PART_BOX.test(field.label.trim()) && shown === attempt.text) return true;
        if (flaggedEmpty && (password ? shown === answer.text : alreadyFilled(shown, answer.text))) return true;
      }
      // A two-place box can drop a month's or day's leading zero as it is typed (Nike's Month and
      // Day show "5" for "05"): the same number, so filled, unless the site flags it. A day or
      // month box can stay flagged until the whole date is in (Nike's Day, until its Year).
      if (/^0[1-9]$/.test(answer.text) && maxLength === 2 && shown === answer.text.slice(1)
        && (/\b(day|month)\b/i.test(field.label) || !(await siteFlagsInvalid(cdp, field.pqId)))) return true;
      const attrs = await cdp.evaluate<string>(`(el => ["type", "inputmode", "maxlength", "pattern", "placeholder"].map(a => el.getAttribute(a) && a + "=" + el.getAttribute(a)).filter(Boolean).join(" "))(${query(sel(field.pqId))})`);
      // Nothing at all about a password: even its shape gives away its length and symbols.
      if (field.inputType === "password" || password) {
        ctx.log(msg("{field}: the field didn't take what was typed ({@hints})", { field: field.label, hints: attrs || msg("no input hints") }));
        return false;
      }
      // Describe the mismatch by shape only (digits as 9, letters as a), never the values.
      const shape = (v: string) => v.replace(/\d/g, "9").replace(/[a-z]/gi, "a");
      ctx.log(msg("{field}: typed \"{typed}\" but the field shows \"{shown}\" ({@hints})", { field: field.label, typed: shape(answer.text), shown: shape(shown), hints: attrs || msg("no input hints") }));
      return false;
    }
    case "choice": {
      // Where no option fits, the answer's second choice (a card preference of "no preference"
      // takes "Building credit"), then its others in turn (a breed list's mixed breed of its size):
      // the best-ranked option the list has.
      const ranks = [answer.option, ...(answer.otherwise ? [answer.otherwise] : []), ...(answer.then ?? [])];
      const best = <T>(items: T[], texts: (item: T) => string[]): T | undefined => {
        for (const rank of ranks) {
          const found = items.find((item) => texts(item).some((t) => rank.test(t)));
          if (found) return found;
        }
        return undefined;
      };
      if (field.custom) return pickCustomOption(ctx, field, ranks.map((rank) => (t: string) => rank.test(t)));
      if (field.control === "select") {
        const option = best((await selectOptions(cdp, field)).filter((o) => o.value !== ""), (o) => [o.text, o.value]);
        if (!option) {
          // Counts only: which option was wanted could say something about the person.
          ctx.log(msg("{field}: no option fits your profile ({count} options, {valued} with values)", { field: field.label, count: field.options.length, valued: field.options.filter((o) => o.value !== "").length }));
          return false;
        }
        return field.value === option.value || chooseNative(ctx, field, option);
      }
      if (field.control !== "radio") return false;
      // By its label first, then by its other wordings (its tile's text, aria-label, value: PageField.alt).
      const members = all.filter((f) => f.group === field.group);
      const target = best(members, (f) => [f.label.trim()]) ?? best(members, (f) => f.alt ?? []);
      if (!target) return false;
      if (target.tile) return chooseTile(ctx, target, members);
      if (!target.checked) await cdp.click(sel(target.clickId));
      return isChecked(cdp, target.pqId);
    }
  }
}

/**
 * Chooses `option` in a native list. A list a page's framework keeps its own copy of can drop a
 * choice set from outside (Credit One's State, left empty a moment later): then it is chosen from
 * the keyboard, as a person picking by typing does, whose keys the page trusts. True once the list
 * holds it.
 */
async function chooseNative(ctx: AdapterContext, field: PageField, option: PageField["options"][number]): Promise<boolean> {
  const { cdp } = ctx;
  const holds = async () => (await readValue(cdp, field.pqId)) === option.value;
  await cdp.select(sel(field.pqId), option.value);
  await cdp.sleep(300);
  if (await holds()) return true;
  await cdp.evaluate(`${query(sel(field.pqId))}?.focus()`);
  await cdp.typeKeys(option.text, 30);
  await cdp.evaluate(`${query(sel(field.pqId))}?.blur()`);
  await cdp.sleep(300);
  return holds();
}

/** A date's parts from an answer's text: "1990-05-14" or "05/14/1990" (formatDob), or "05/14" without the year. */
function dateParts(text: string): Partial<Record<"month" | "day" | "year", number>> | null {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (iso) return { year: Number(iso[1]), month: Number(iso[2]), day: Number(iso[3]) };
  const us = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/.exec(text);
  return us ? { month: Number(us[1]), day: Number(us[2]), ...(us[3] ? { year: Number(us[3]) } : {}) } : null;
}

/**
 * Types a date into a field drawn as spinbuttons for its parts (PageField.segments): each part
 * clicked and its digits typed, as a person would, in the page's order (MUI moves on to the next
 * part by itself; a part clicked anew takes its own digits all the same). Filled once every part
 * reads the number typed (aria-valuenow, else its text). Nothing about the date goes to the log.
 */
async function typeDateParts(ctx: AdapterContext, field: PageField, text: string): Promise<boolean> {
  const { cdp } = ctx;
  const want = dateParts(text);
  const segments = field.segments ?? [];
  if (!want || segments.some((s) => want[s.part] === undefined)) return false;
  const shows = (pqId: string) => cdp.evaluate<number>(`(el => { if (!el) return NaN; const n = el.getAttribute("aria-valuenow"); return /^\\d+$/.test(n || "") ? Number(n) : /^\\d+$/.test(el.textContent.trim()) ? Number(el.textContent.trim()) : NaN; })(${query(sel(pqId))})`);
  const typed = async () => (await Promise.all(segments.map(async (s) => (await shows(s.pqId)) === want[s.part]))).every(Boolean);
  if (await typed()) return true;
  for (const segment of segments) {
    const value = want[segment.part]!;
    await cdp.click(sel(segment.pqId));
    const focused = await cdp.evaluate<boolean>(`(() => { ${DEEP} const el = deepOne(${JSON.stringify(sel(segment.pqId))}); const a = deepActive(); return !!el && !!a && (deepContains(el, a) || deepContains(a, el)); })()`);
    if (!focused) {
      ctx.log(msg("{field}: its {part} part didn't take the keyboard focus", { field: field.label, part: segment.part }));
      return false;
    }
    await cdp.typeKeys(String(value).padStart(segment.part === "year" ? 4 : 2, "0"), 50);
    await cdp.sleep(100);
  }
  await cdp.evaluate(`(() => { ${DEEP} deepActive()?.blur?.(); })()`);
  await cdp.sleep(200);
  if (await typed()) return true;
  ctx.log(msg("{field}: its parts didn't take the date typed ({parts})", { field: field.label, parts: segments.map((s) => s.part).join(", ") }));
  return false;
}

/**
 * Moves a range slider to the profile's figure: a native range input set as a person dragging it
 * would leave it (snapped to its step, the page told by input and change events), an ARIA slider
 * (Radix's) moved with the keys: Home, then one step right at a time. A figure outside the
 * slider's range isn't one it can show, so the slider is left for the user.
 */
async function slideTo(ctx: AdapterContext, field: PageField, text: string): Promise<boolean> {
  const { cdp } = ctx;
  const want = Number(text.replace(/[^\d.]/g, ""));
  if (!text || !Number.isFinite(want)) return false;
  const box = query(sel(field.pqId));
  const range = await cdp.evaluate<{ native: boolean; min: number; max: number; step: number; now: number }>(`(el => {
    const native = el.tagName === "INPUT";
    const num = (v, d) => (v === null || v === "" || isNaN(Number(v)) ? d : Number(v));
    return native
      ? { native, min: num(el.min, 0), max: num(el.max, 100), step: el.step === "any" ? 0 : num(el.step, 1), now: Number(el.value) }
      : { native, min: num(el.getAttribute("aria-valuemin"), 0), max: num(el.getAttribute("aria-valuemax"), 100), step: 0, now: num(el.getAttribute("aria-valuenow"), NaN) };
  })(${box})`);
  if (want < range.min || want > range.max) {
    ctx.log(msg("{field}: the slider runs from {min} to {max}, which leaves your answer out", { field: field.label, min: String(range.min), max: String(range.max) }));
    return false;
  }
  const close = (now: number, step: number) => Math.abs(now - want) <= Math.max(step / 2, 1e-9);
  if (range.native) {
    const now = await cdp.evaluate<number>(`(el => {
      el.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, ${JSON.stringify(String(want))});
      el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      el.blur();
      return Number(el.value);
    })(${box})`);
    return close(now, range.step || 1);
  }
  const now = () => cdp.evaluate<number>(`(el => Number(el?.getAttribute("aria-valuenow")))(${box})`);
  await cdp.evaluate(`${box}?.focus()`);
  await cdp.press("Home");
  const start = await now();
  await cdp.press("ArrowRight");
  const step = (await now()) - start;
  if (!(step > 0)) return false;
  for (let presses = 1; presses < 1000 && (await now()) < want - step / 2; presses++) await cdp.press("ArrowRight");
  return close(await now(), step);
}

/**
 * Page-side: visible suggestions containing `key`, tagged for clicking. Uses
 * role="option" when the site marks them up, else common list-item markup,
 * keeping the innermost match so each suggestion appears once.
 */
const SUGGESTIONS = (key: string, inputSel: string, anyOption = false) => `(() => {
  ${DEEP}
  const key = ${JSON.stringify(key.toLowerCase())};
  const input = deepOne(${JSON.stringify(inputSel)});
  const shown = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  const listed = el => el !== input && !deepContains(el, input) && shown(el) && el.innerText.length < 250;
  const matches = el => listed(el) && el.innerText.toLowerCase().includes(key);
  const innermost = found => found.filter(el => !found.some(other => other !== el && el.contains(other)));
  const pickFrom = selector => innermost(deepAll(selector).filter(matches));
  let items = pickFrom('[role="option"]');
  // With anyOption, the lookup's other ARIA options too, after those repeating what was typed: a
  // breed lookup lists its mixed breeds whatever is typed (Pets Best's "Mixed Breed (20 - 55 lbs)").
  if (${anyOption}) items = [...items, ...innermost(deepAll('[role="option"]').filter(listed)).filter(el => !items.includes(el))];
  if (!items.length) items = pickFrom('[role="listbox"] > *, li, .pac-item, [class*="suggestion" i], [class*="option" i], [data-testid*="suggestion" i], [data-testid*="option" i]');
  // Join child parts with spaces: "<b>1 Main St</b><span>Seattle, WA</span>" reads "1 Main StSeattle" otherwise.
  const textOf = el => (el.children.length ? [...el.children].map(c => c.innerText) : [el.innerText]).join(" ").trim().replace(/\\s+/g, " ");
  return items.map(el => ({ pqId: (el.dataset.pqId ??= "pq" + Math.random().toString(36).slice(2, 10)), text: textOf(el) }));
})()`;

/** Page-side: the text of every visible ARIA option, whatever it says. */
const OPTIONS_SHOWN = `(() => {
  ${DEEP}
  return deepAll('[role="option"]').filter(el => el.getClientRects().length > 0).map(el => el.innerText.trim()).join("\\n");
})()`;

/**
 * Types into a lookup field key by key (lookups often only react to key
 * presses), then picks the suggestion ranked first by `pick`. Returns false,
 * handing the field to the user, when no suggestion matches: never guesses.
 * Without `pick` there is nothing to choose, so what was typed stays.
 */
async function pickSuggestion(ctx: AdapterContext, field: PageField, text: string, ranks: Matcher[]): Promise<boolean> {
  const { cdp } = ctx;
  const input = sel(field.pqId);
  // A test that counts only where another box shows the profile's ZIP already (LookupMatcher), read before typing.
  const zipShown = ranks.some((m) => (m as LookupMatcher).onlyWithZip)
    && (await cdp.evaluate<string[]>(`(() => { ${DEEP} const input = deepOne(${JSON.stringify(input)}); return deepAll("input").filter(el => el !== input).map(el => el.value); })()`)).some((v) => v.trim().startsWith(ctx.profile.zip));
  const pick = ranks.filter((m) => !(m as LookupMatcher).onlyWithZip || zipShown);
  // A box the site flags before anything is typed says nothing by its flag (see applyAnswer's flaggedEmpty).
  const flaggedBefore = await cdp.evaluate<boolean>(`(el => el?.getAttribute("aria-invalid") === "true")(${query(input)})`);
  await cdp.fill(input, text, { blur: false, keyByKey: true });
  // Suggestions repeat the start of what was typed, e.g. the house number and street name.
  const key = text.trim().split(/\s+/).slice(0, 2).join(" ");
  const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const typed = squash(text);
  type Suggestion = { pqId: string; text: string };
  /**
   * The suggestions once the list stops changing. Lookups that query on every key press
   * (Barclays) redraw the list as each answer arrives, and answers arrive out of order.
   * `listed` tells whether the lookup showed any list at all, even one without our street.
   */
  const settle = async (timeoutMs: number): Promise<{ found: Suggestion[]; listed: boolean }> => {
    const deadline = Date.now() + timeoutMs;
    let found: Suggestion[] = [];
    let shown = "";
    let last = "";
    let still = 0;
    while (Date.now() < deadline) {
      await cdp.sleep(250);
      found = await cdp.evaluate<Suggestion[]>(SUGGESTIONS(key, input, pick.length > 0));
      shown = await cdp.evaluate<string>(OPTIONS_SHOWN);
      const now = `${found.map((s) => s.text).join("\n")}\n\n${shown}`;
      still = now === last ? still + 1 : 0;
      last = now;
      if ((found.length || shown) && still >= 3) break;
    }
    return { found, listed: found.length > 0 || shown !== "" };
  };
  /**
   * Asks the lookup again for the whole street: deletes the last character and types it
   * again, once the answer to the shorter query is in, so the answer shown is the latest.
   * Typing a street key by key sends a query per key press, and on Barclays the answer to a
   * shorter one ("12 M") often arrives last and replaces the list for the whole street.
   */
  const askAgain = async (): Promise<void> => {
    await cdp.evaluate(`(el => { el.focus(); try { el.setSelectionRange(el.value.length, el.value.length); } catch {} })(${query(input)})`);
    if (squash(await readValue(cdp, field.pqId)) !== typed) {
      await cdp.fill(input, text, { blur: false, keyByKey: true });
      return;
    }
    await cdp.press("Backspace");
    await settle(2000);
    await cdp.typeKeys(text.slice(-1));
  };
  const leave = () => cdp.evaluate(`${query(input)}?.blur()`);
  // Everything else on the page, to tell whether a pick filled in other fields (city, ZIP).
  const others = `(() => {
    ${DEEP}
    const input = deepOne(${JSON.stringify(input)});
    return JSON.stringify(deepAll("input, select").filter(el => el !== input).map(el => el.type === "checkbox" || el.type === "radio" ? el.checked : el.value));
  })()`;
  /**
   * Whether a pick took effect: the field shows the suggestion or the site's expanded
   * address (Capital One, often a moment later), or it kept exactly what we typed and
   * the list closed (Discover) or other fields filled in (Carvana keeps its list open).
   */
  const tookEffect = async (chosen: string, before: string): Promise<boolean> => {
    const start = Date.now();
    for (;;) {
      const value = squash(await readValue(cdp, field.pqId));
      if (value === squash(chosen) || (value !== typed && value !== "")) return true;
      // A react-select lookup (Costa's country) empties its box and shows the choice beside it,
      // in its value container: within three levels up, below the container that holds the list.
      if (value === "") {
        const shownBeside = await cdp.evaluate<boolean>(`(el => { for (let b = el?.parentElement, i = 0; b && i < 3; b = b.parentElement, i++) if (b.innerText.includes(${JSON.stringify(chosen)})) return true; return false; })(${query(input)})`);
        if (shownBeside) return true;
      }
      // Give a late expansion time to arrive before settling for the typed street.
      if (value === typed && Date.now() - start >= 1200) {
        const listOpen = (await cdp.evaluate<unknown[]>(SUGGESTIONS(key, input))).length > 0;
        const now = await cdp.evaluate<string>(others);
        // A site that remembers an earlier visit may already show our city and ZIP.
        const showsOurs = now.toLowerCase().includes(ctx.profile.zip) && now.toLowerCase().includes(ctx.profile.city.toLowerCase());
        if (!listOpen || now !== before || showsOurs) return true;
      }
      if (Date.now() - start > 2500) return false;
      await cdp.sleep(250);
    }
  };
  let suggestions: Suggestion[] = [];
  /** Why the last matching suggestion wasn't picked, if one was found. */
  let failure: "changed" | "ignored" | null = null;
  let listedAny = false;
  // A list without our street may answer an earlier, shorter query: ask again, twice at most.
  for (let round = 0; round < 3; round++) {
    if (round > 0) await askAgain();
    const { found, listed } = await settle(6000);
    suggestions = found;
    listedAny ||= listed;
    const re = pick.find((r) => suggestions.some((s) => r.test(s.text)));
    if (!re) {
      // The lookup has nothing to offer, or the answer nothing to choose among its suggestions.
      if (!listed || !pick.length) break;
      continue;
    }
    let match = suggestions.find((s) => re.test(s.text))!;
    const chosen = match.text;
    const position = suggestions.indexOf(match) + 1;
    const before = await cdp.evaluate<string>(others);
    // Lists can redraw as late answers arrive, so re-find the suggestion and retry the
    // click, then fall back to the keyboard: arrow down to it and press Enter.
    let took = false;
    let vanished = false;
    for (let attempt = 0; attempt < 3 && !took; attempt++) {
      try {
        await cdp.click(sel(match.pqId), 1500);
        took = await tookEffect(chosen, before);
      } catch {
        await cdp.sleep(300);
      }
      if (took) break;
      const again = (await cdp.evaluate<Suggestion[]>(SUGGESTIONS(key, input, pick.length > 0))).find((s) => re.test(s.text));
      if (!again) {
        vanished = true;
        break;
      }
      match = again;
    }
    if (!took && !vanished) took = (await pickByKeyboard(cdp, input, re)) && (await tookEffect(chosen, before));
    if (took) {
      // Leave the field so a list left open (Carvana) can't swallow the next click.
      await leave();
      // A box that takes only its own suggestions says so if it still flags the pick: not taken.
      if (!flaggedBefore && (await siteFlagsInvalid(cdp, field.pqId))) {
        ctx.log(msg("{field}: the site still flags it after suggestion {position} of {count} was picked", { field: field.label, position, count: suggestions.length }));
        failure = "ignored";
        break;
      }
      ctx.log(msg("{field}: picked suggestion {position} of {count}", { field: field.label, position, count: suggestions.length }));
      return true;
    }
    failure = vanished ? "changed" : "ignored";
    // Our suggestion was replaced by a late answer: ask again. One that stays but won't take
    // a pick won't take one after asking again either.
    if (!vanished) break;
  }
  await leave();
  if (!listedAny || !pick.length) {
    // The lookup offered nothing at all (Wells Fargo marks its address box as a lookup, but
    // none comes up): the box is a plain one, so the street stays as typed, unless the site
    // won't take it without a pick. So does an answer with nothing to pick (a ZIP, where
    // Talbots' box lists whole addresses).
    const kept = squash(await readValue(cdp, field.pqId)) === typed && !(await siteFlagsInvalid(cdp, field.pqId));
    const why = listedAny ? msg("there is nothing to pick among its suggestions") : msg("no suggestions came up");
    ctx.log(kept ? msg("{field}: {@why}, keeping it as typed", { field: field.label, why }) : msg("{field}: {@why}, and the site won't take it as typed", { field: field.label, why }));
    return kept;
  }
  if (failure === "changed") ctx.log(msg("{field}: the suggestion list kept changing, so it couldn't be picked", { field: field.label }));
  else if (failure === "ignored") ctx.log(msg("{field}: the site didn't take the matching suggestion when it was picked", { field: field.label }));
  else {
    // Why, where the test can say so without the profile's values: "1 names your street in another town".
    const explain = (pick[0] as LookupMatcher | undefined)?.explain;
    const counts = new Map<string, number>();
    for (const s of explain ? suggestions : []) counts.set(explain!(s.text), (counts.get(explain!(s.text)) ?? 0) + 1);
    const why = [...counts].map(([what, n]) => msgn(n, "{n} names {@what}", "{n} name {@what}", { what })).join(", ");
    ctx.log(why ? msg("{field}: none of {count} suggestions matched your profile ({@why})", { field: field.label, count: suggestions.length, why }) : msg("{field}: none of {count} suggestions matched your profile", { field: field.label, count: suggestions.length }));
  }
  return false;
}

/** Page-side: an option's text, said once, though web components (Chase's) repeat it for screen readers. */
// Screen-reader suffixes go too: Wells Fargo reads the chosen state as "NV Selected".
const OPTION_TEXT = `const optionText = el => el.innerText.trim().replace(/\\s+/g, " ").replace(/^(.+) \\1$/, "$1").replace(/,? \\(?selected\\)?$/i, "");`;

/**
 * Answers a custom (ARIA) dropdown: opens it, picks the option whose text
 * matches, and checks the dropdown now shows it. Clicks the option first; some
 * dropdowns (Carvana's) only take a choice from the keyboard, so it then moves
 * the highlight with the arrow keys and presses Enter. Never guesses.
 */
async function pickCustomOption(ctx: AdapterContext, field: PageField, matches: ((text: string) => boolean) | Array<(text: string) => boolean>, quiet = false): Promise<boolean> {
  const { cdp } = ctx;
  const box = sel(field.pqId);
  // Best first: the first test any option passes picks it.
  const ranks = Array.isArray(matches) ? matches : [matches];
  if (field.value && ranks.some((m) => m(field.value))) return true;
  const listOptions = `(() => {
    ${DEEP}
    ${OPTION_TEXT}
    const box = deepOne(${JSON.stringify(box)});
    const popup = box && byId(box, box.getAttribute("aria-controls"));
    // A dropdown inside a web component (Chase's) lists its options in that component, so
    // another open list on the page (an address lookup's) can't be mistaken for its options.
    const scope = popup || box?.getRootNode().host || document;
    let found = deepAll('[role="option"]', scope).filter(el => el.getClientRects().length > 0);
    // Options without the role (react-select's, Figo's: "react-select-PetType-option-0"), in the
    // list the box names or beside the box: by their ids or classes, the innermost of each.
    if (!found.length && box) {
      const near = popup || [box.parentElement, box.parentElement?.parentElement, box.parentElement?.parentElement?.parentElement, box.parentElement?.parentElement?.parentElement?.parentElement].filter(Boolean).at(-1);
      const like = near ? [...near.querySelectorAll('[id*="-option-"], [class*="option" i]')].filter(el => el.getClientRects().length > 0 && !el.querySelector("input, select, textarea") && optionText(el)) : [];
      found = like.filter(el => !like.some(other => other !== el && el.contains(other)));
    }
    return found.map(el => ({ pqId: (el.dataset.pqId ??= "pq" + Math.random().toString(36).slice(2, 10)), text: optionText(el) }));
  })()`;
  let options: Array<{ pqId: string; text: string }> = [];
  // What opens it: the dropdown itself, or the control around a box drawn out of sight (PageField.clickId).
  const opener = sel(field.clickId);
  // A first click can be spent closing some other open list, so try opening twice.
  for (let attempt = 0; attempt < 2 && !options.length; attempt++) {
    await cdp.click(opener);
    const deadline = Date.now() + 2500;
    while (Date.now() < deadline && !options.length) {
      await cdp.sleep(200);
      options = await cdp.evaluate(listOptions);
    }
  }
  /**
   * Closes the list again by clicking its box, as a person would; Escape could close the whole
   * dialog the form lives in. An open list can lay a transparent backdrop over the page (Angular
   * CDK's, on Truist's) that covers the box: a click on the backdrop is what closes it then.
   */
  const close = async () => {
    try {
      await cdp.click(opener);
    } catch (err) {
      if (!(err instanceof Error && /off screen or covered/.test(err.message))) throw err;
      const closed = await cdp.evaluate<boolean>(`(el => { el?.click(); return !!el; })(${query(".cdk-overlay-backdrop-showing")})`);
      if (!closed) throw err;
    }
  };
  const option = ranks.map((m) => options.find((o) => m(o.text))).find(Boolean);
  if (!option) {
    if (!quiet) ctx.log(options.length ? msg("{field}: no option fits your profile (options: {options})", { field: field.label, options: options.map((o) => `"${o.text}"`).join(", ") }) : msg("{field}: no option fits your profile (options: none appeared)", { field: field.label }));
    await close();
    return false;
  }
  // An <input type="button"> dropdown (Truist's) shows its choice as its value; a box that takes no
  // typing (react-select's, Figo's), beside it.
  const shows = async () => (await cdp.evaluate<string>(`(el => el ? (el.tagName === "INPUT" ? el.value || (el.type !== "button" ? el.parentElement?.innerText ?? "" : "") : el.innerText) : "")(${query(box)})`)).includes(option.text);
  await cdp.click(sel(option.pqId));
  await cdp.sleep(300);
  if (await shows()) return true;

  await cdp.evaluate(`${query(box)}?.focus()`);
  await cdp.press("ArrowDown");
  const highlighted = `(() => {
    ${DEEP}
    ${OPTION_TEXT}
    const box = deepOne(${JSON.stringify(box)});
    const active = byId(box, box?.getAttribute("aria-activedescendant")) || deepActive();
    return active?.getAttribute("role") === "option" ? optionText(active) : null;
  })()`;
  for (let step = 0; step <= options.length + 1; step++) {
    await cdp.sleep(60);
    const current = await cdp.evaluate<string | null>(highlighted);
    if (current !== null && current === option.text) {
      await cdp.pressEnterSafely();
      await cdp.sleep(300);
      return shows();
    }
    await cdp.press("ArrowDown");
  }
  await close();
  return false;
}

/** Highlights a lookup's suggestion with the arrow keys and picks it with Enter. */
async function pickByKeyboard(cdp: Cdp, input: string, re: Matcher): Promise<boolean> {
  await cdp.evaluate(`${query(input)}?.focus()`);
  // The highlight is named by the input's aria-activedescendant, or by its list's (Carvana's).
  const highlighted = `(() => {
    ${DEEP}
    const box = deepOne(${JSON.stringify(input)});
    const lists = deepAll('[role="listbox"]').filter(el => el.getClientRects().length > 0);
    const active = [box, ...lists].map(el => byId(box, el?.getAttribute("aria-activedescendant"))).find(Boolean) ||
      deepOne('[role="option"][aria-selected="true"], [role="option"].is-active, [role="option"][data-highlighted]');
    return active ? active.innerText.trim().replace(/\\s+/g, " ") : null;
  })()`;
  for (let step = 0; step < 10; step++) {
    await cdp.press("ArrowDown");
    await cdp.sleep(120);
    const current = await cdp.evaluate<string | null>(highlighted);
    if (current !== null && re.test(current)) {
      await cdp.pressEnterSafely();
      return true;
    }
  }
  return false;
}

function fieldName(field: PageField): string {
  const name = (field.control === "radio" ? field.question : field.label) || field.name || msg("an unlabeled field");
  // Consent checkboxes are labelled by a whole paragraph (Citi's runs to 500 characters).
  const short = name.length <= 100 ? name : `${name.slice(0, 100).replace(/\s+\S*$/, "")} (...)`;
  // Without a closing period or required-field asterisk: names are listed inside sentences.
  return short.replace(/[\s.*]+$/, "");
}

/** What the page said as it stayed, for a hand-off: ' It says: "..."', or what its replies answered, or "". */
function itSaid(alert: string, answered: string): string {
  if (alert) return ` ${msg("It says: \"{text}\"", { text: alert })}`;
  if (!answered) return "";
  return ` ${/[.!?]$/.test(answered) ? msg("It answered: \"{text}\"", { text: answered }) : msg("It answered: \"{text}\".", { text: answered })}`;
}

/** Question names as a sentence's end: "A, B." but "Do you have a car?" keeps its own mark. */
function listed(names: string[]): string {
  const text = names.join(", ");
  return /[?!]$/.test(text) ? text : `${text}.`;
}

/** A hand-off for fields only the user can fill, as one sentence: "It needs A, B and C filled in." */
export function needsFilling(names: string[]): string {
  const text = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? "");
  return msg("It needs {fields} filled in.", { fields: text });
}

export { PERSONAL_FIELDS, redactor } from "./redact";

/** Saves the options the user picked, during a hand-off, for questions the profile had no answer for. */
async function learnAnswers(ctx: AdapterContext, asked: PageField[], form?: string): Promise<void> {
  if (!asked.length || !ctx.saveAnswer) return;
  const now = (await scanPage(ctx.cdp, form)).fields;
  for (const field of asked) {
    let picked = "";
    if (field.group) picked = now.find((f) => f.group === field.group && f.checked)?.label ?? "";
    else {
      const current = now.find((f) => f.pqId === field.pqId);
      if (current?.custom) picked = current.value;
      else if (current) picked = current.options.find((o) => o.value !== "" && o.value === current.value)?.text ?? "";
    }
    if (picked.trim() && questionText(field).trim()) await ctx.saveAnswer(questionText(field), picked.trim());
  }
}

/** Waits for a button the site enables once the step is complete; false if it stays disabled. */
async function waitForEnabled(cdp: Cdp, pqId: string, timeoutMs = 5000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  const probe = `(el => !!el && !el.disabled && el.getAttribute("aria-disabled") !== "true")(${query(sel(pqId))})`;
  while (Date.now() < deadline) {
    if (await cdp.evaluate<boolean>(probe)) return true;
    await cdp.sleep(250);
  }
  return false;
}

/**
 * When the page's document was created, which tells one load of a page from the next; NaN while
 * a navigation is replacing it.
 */
function loadedAt(cdp: Cdp): Promise<number> {
  return cdp.evaluate<number>("performance.timeOrigin").catch((err) => {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    return NaN;
  });
}

/** Clicks the first visible button whose text matches, e.g. to open a site's form. */
export async function clickButton(cdp: Cdp, text: RegExp, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const button = (await scanPage(cdp)).buttons.find((b) => !b.disabled && text.test(b.text));
    if (button) {
      try {
        await clickPastCovers(cdp, sel(button.pqId), 2000);
        return;
      } catch (err) {
        // Drawn anew as it was about to be clicked: found again, while there is time (see clickLink).
        if (!(err instanceof Error && /^(Nothing to click for|Timed out waiting for "\[data-pq-id)/.test(err.message)) || Date.now() > deadline) throw err;
      }
    }
    await cdp.sleep(300);
  }
  throw new Error(msg("Couldn't find the \"{button}\" button", { button: text.source }));
}

/**
 * Identifies a question across rescans: radio groups by group, other fields by name when they
 * have one, numbered among the boxes sharing that name (Upgrade's phone number is three boxes
 * all named "borrowerPhoneNumber"). Not by label: sites relabel a box once it is filled.
 */
function fieldKey(f: PageField, all: PageField[]): string {
  if (f.group) return f.group;
  if (!f.name) return f.pqId;
  const twins = all.filter((o) => !o.group && o.control === f.control && o.name === f.name);
  return `name:${f.control}:${f.name}#${twins.indexOf(f)}`;
}

/** A dropdown's prompt, even one with a value of its own (Vacations To Go's "Select title" is "N"). */
const PROMPT = /^(select|choose|please (select|choose)|--)/i;

function isAnswered(field: PageField, all: PageField[]): boolean {
  if (field.group) return all.some((f) => f.group === field.group && f.checked);
  if (field.control === "checkbox") return field.checked;
  if (field.control === "select" && !field.custom) {
    const chosen = field.options.find((o) => o.value === field.value);
    return field.value !== "" && !PROMPT.test(chosen?.text.trim() ?? "");
  }
  return field.value !== "";
}

/**
 * The profile's answer, by the site's own questions and then the global ones, except that a
 * sign-up agrees to the site's terms, as creating the account does, and unticks optional
 * marketing boxes (planSignUp). `keepTicked` marks one the site turned out to need ticked, which
 * is ticked: a marketing box ticked again, or a terms box the site doesn't mark required, or words
 * so that nothing knows it, which its button waited for (termsWaitedFor).
 */
function planFor(field: PageField, ctx: AdapterContext, rules: StepRules, keepTicked = false): ReturnType<typeof planSignUp> & { site?: SiteQuestionEntry } {
  // A hard-pull application's box that agrees to it, its terms or its credit check is the user's to tick, as they apply.
  if ((rules.hardPull || ctx.hardPull) && field.control === "checkbox" && isApplicationConsent(field, ctx, rules)) return { question: APPLICATION_CONSENT, answer: { kind: "leave" } };
  const signUp = rules.signUp ? planSignUp(field, ctx.profile, rules.questions) : null;
  const tick = signUp && keepTicked && field.control === "checkbox" && (signUp.answer?.kind === "uncheck" || !signUp.answer || signUp.answer.kind === "leave");
  const planned = tick ? { question: signUp.question ?? "termsAgreement", answer: { kind: "check" } as Answer } : signUp ?? plan(field, ctx.profile, rules.questions);
  // The profile has no SSN or date of birth for it: left to the user, who may add it in the profile.
  if (missingFor(planned.question, ctx.profile)) return { question: planned.question, answer: null };
  if (planned.answer || (planned.question && NOT_FROM_SITE.has(planned.question))) return planned;
  // A question the profile can't answer that the user has answered under Profile > Site questions.
  const site = siteQuestionFor(ctx, field);
  return site ? { question: planned.question ?? "siteQuestion", answer: answerOf(site), site } : planned;
}

/** The question a hard-pull application's consent box is planned as (planFor): left for the user, never a site question. */
const APPLICATION_CONSENT = "applicationConsent";

/**
 * Whether a hard-pull application's checkbox agrees, consents, authorizes or certifies anything
 * (APPLICATION_CONSENT_BOX), or is a box the global questions would tick as agreeing to terms or
 * authorizing an SSN check: the user ticks it as they apply.
 */
function isApplicationConsent(field: PageField, ctx: AdapterContext, rules: StepRules): boolean {
  if (APPLICATION_CONSENT_BOX.test(field.haystack)) return true;
  const question = plan(field, ctx.profile, rules.questions).question;
  return question === "termsAgreement" || question === "ssnAuthorization";
}

/**
 * Sign-ups only: a box that agrees to the site's terms by its wording or its name ("Terms,
 * conditions, and privacy agreement" at Pet Food Express, Unity by Hard Rock's unlabelled
 * "consentTerms"), for a button the site greys out, or a create the site turns down ("Please agree
 * to all terms and conditions"), until it is ticked. Never one for texts or calls, which only the
 * user agrees to.
 */
const TERMS_BOX = /terms|conditions|privacy (policy|agreement|notice)|user agreement/;
const NOT_TERMS = /\b(texts?|sms|text messages|calls?|autodialed|mobile alerts)\b/;
/** A site's say that the account needs its terms agreed to. */
const AGREE_FIRST = /\b(agree|accept|consent)\b.{0,40}\b(terms|conditions|privacy)\b|\b(terms|conditions)\b.{0,40}\b(must|required|be accepted|be agreed)\b/i;

/** Questions never answered from a site question: only the user has the code, and the rest are the profile's own. */
const NOT_FROM_SITE = new Set(["oneTimeCode", "accountPassword", "ssn", "ssnLast4", "securityQuestion"]);

/** The site question a field asks, if it has a saved answer. Never for a password box or a checkbox. */
function siteQuestionFor(ctx: AdapterContext, field: PageField): SiteQuestionEntry | undefined {
  const control = answerControl(field.control);
  if (!control || field.inputType === "password" || !ctx.siteQuestions?.length) return undefined;
  const entry = findSiteQuestion(ctx.siteQuestions, questionText(field), control);
  return entry?.answer ? entry : undefined;
}

/**
 * A question for the site questions, as the page asks it: its wording, profile values taken out,
 * and a choice's options. A custom dropdown is opened to read them, and closed again.
 */
async function askedQuestion(ctx: AdapterContext, field: PageField, all: PageField[], redact: (s: string) => string, rejected?: string): Promise<AskedQuestion | null> {
  const control = answerControl(field.control);
  const question = redact(questionText(field)).replace(/[\s*:]+$/, "").trim().slice(0, 200);
  if (!control || field.inputType === "password" || !question) return null;
  let options: string[] = [];
  if (field.control === "radio") options = all.filter((f) => f.group === field.group).map((f) => f.label.trim());
  else if (field.control === "select" && !field.custom) options = field.options.filter((o) => o.value !== "" && !PROMPT.test(o.text.trim())).map((o) => o.text.trim());
  else if (field.control === "select") {
    try {
      await pickCustomOption(ctx, field, (t) => { options.push(t.trim()); return false; }, true);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") throw err;
      ctx.log(msg("{question}: couldn't read its options ({problem})", { question, problem: err instanceof Error ? err.message : String(err) }));
    }
  }
  options = [...new Set(options.filter(Boolean).map(redact))].slice(0, 300);
  return { question, control, options, ...(rejected ? { rejected } : {}) };
}

/**
 * A hand-off naming site questions also says where to answer them for next time, before its "Then
 * click Continue": by name, where the hand-off names other questions too (`all` false).
 */
function withSiteQuestions(reason: string, open: AskedQuestion[], all: boolean): string {
  const one = open.length === 1;
  const names = open.map((q) => `"${q.question}"`);
  const pointer = all
    ? one ? msg("Answer it once under Profile > Site questions and later runs fill it in.") : msg("Answer them once under Profile > Site questions and later runs fill them in.")
    : one ? msg("Answer {questions} once under Profile > Site questions and later runs fill it in.", { questions: names[0]! }) : msg("Answer {questions} once under Profile > Site questions and later runs fill them in.", { questions: `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` });
  const then = " Then click Continue in the sidebar.";
  if (reason.endsWith(then)) return msg("{@needs} {@pointer} Then click Continue in the sidebar.", { needs: reason.slice(0, -then.length), pointer });
  const at = reason.lastIndexOf(" Then click Continue");
  return at === -1 ? msg("{@reason} {@pointer}", { reason, pointer }) : `${reason.slice(0, at)} ${pointer}${reason.slice(at)}`;
}

/**
 * Sign-ups only: the page's fields, less those in other forms than the one holding its create or
 * Next button. Footer sign-ups for texts and emails (Journeys', REI's) are forms of their own,
 * never filled. Fields outside any form stay.
 */
/** Leaves out sign-in forms, which a sign-up must not fill (Overstock shows one beside its create form). */
function withoutSignIn(scan: PageScan): PageScan {
  return { ...scan, fields: scan.fields.filter((f) => !f.signIn) };
}

/** Field names as a hand-off lists them, quoted: "A", "B" and "C". */
function quoted(fields: PageField[], redact: (s: string) => string): string {
  const names = [...new Set(fields.map((f) => `"${redact(fieldName(f))}"`))];
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? "");
}

/**
 * Sign-ups only: why a page the run filled nothing on (`filledHere`) is no step to click `button`
 * on, or for a test run to stop on, though it shows boxes, as the end of "Nothing on this page was
 * filled: ...", or "" where it is one. Read in `scan` as the page shows it, sign-in forms included,
 * among the boxes and lists of `button`'s form and those outside any form, left empty: one in a
 * form read as a sign-in form (PageField.signIn), which a sign-up never fills, though the step's
 * button is beside it (Trust & Will's and JamBase's email-first steps hold the password box a
 * known email gets, hidden, marked as a saved one); or, on the create step (`final`) of a run that
 * filled nothing at all (`filledInRun`), boxes none of which holds anything and none the profile
 * answers. Either way a test run would otherwise read as ready to create an account it typed
 * nothing into.
 */
function nothingFilled(scan: PageScan, button: PageScan["buttons"][number], filledHere: number, filledInRun: number, final: boolean, redact: (s: string) => string): string {
  if (filledHere > 0) return "";
  const boxes = scan.fields.filter((f) => (!button.form || !f.form || f.form === button.form)
    && !f.tile && (f.control === "text" || f.control === "select") && f.inputType !== "search");
  const empty = boxes.filter((f) => !isAnswered(f, scan.fields));
  const signIn = empty.filter((f) => f.signIn);
  if (signIn.length) {
    return msgn(signIn.length, "{fields} is in a form that reads as a sign-in form (it has a box for an existing account's password), which a sign-up never fills", "{fields} are in a form that reads as a sign-in form (it has a box for an existing account's password), which a sign-up never fills", { fields: quoted(signIn, redact) });
  }
  if (final && filledInRun === 0 && empty.length && empty.length === boxes.length) return msg("none of its boxes ({fields}) is one your profile answers", { fields: quoted(empty, redact) });
  return "";
}

/** Leaves out choice tiles (PageField.tile) that read as the step's own buttons: those are clicked only as such. */
function withoutActionTiles(scan: PageScan, rules: StepRules): PageScan {
  const action = (f: PageField) => [rules.next, rules.submit, rules.skip, rules.account].some((re) => re?.test(f.label));
  return scan.fields.some((f) => f.tile && action(f)) ? { ...scan, fields: scan.fields.filter((f) => !f.tile || !action(f)) } : scan;
}

function inActionForm(scan: PageScan, actions: RegExp[]): PageScan {
  const form = scan.buttons.find((b) => b.form && actions.some((re) => re.test(b.text)))?.form;
  return form ? { ...scan, fields: scan.fields.filter((f) => !f.form || f.form === form) } : scan;
}

/**
 * What every account is made of, and the username it signs in with where the form asks for one.
 * A sign-up hands these to the user when they fail, whether or not the site marks them required:
 * Bergdorf Goodman marks none of its boxes.
 */
const ACCOUNT_ESSENTIALS = new Set(["email", "accountPassword", "firstName", "lastName", "fullName", "username"]);

/**
 * Page-side: what the site says about a box it refused, e.g. "Username is taken.": the text its
 * aria-errormessage names, else an error or alert beside it (one its aria-describedby names, or
 * one within three levels up that doesn't hold the box itself), else, while the box is flagged
 * invalid, what its aria-describedby names. Never a hint the box merely carries. Empty if none shows.
 */
const SITE_MESSAGE = (selector: string) => `(() => {
  ${DEEP}
  const el = deepOne(${JSON.stringify(selector)});
  if (!el) return "";
  const ERROR = '[role="alert"], [aria-live="assertive"], [class*="error" i], [class*="invalid" i]';
  const shown = n => n.getClientRects().length > 0 && getComputedStyle(n).visibility !== "hidden";
  const said = n => (n && shown(n) ? n.innerText.trim().replace(/\\s+/g, " ") : "");
  const named = attr => (el.getAttribute(attr) ?? "").split(/\\s+/).map(id => byId(el, id)).filter(Boolean);
  const first = nodes => nodes.map(said).find(Boolean) ?? "";
  const invalid = el.getAttribute("aria-invalid") === "true";
  let text = first(named("aria-errormessage")) || first(named("aria-describedby").filter(n => n.matches(ERROR)));
  for (let box = el.parentElement, i = 0; !text && box && i < 3; box = box.parentElement, i++) {
    text = first([...box.querySelectorAll(ERROR)].filter(n => !deepContains(n, el) && !n.matches(${JSON.stringify(HOLDS_VALUE)}) && !n.querySelector(${JSON.stringify(HOLDS_VALUE)})));
  }
  return text || (invalid ? named("aria-describedby").map(said).filter(Boolean).join(" ") : "");
})()`;

/**
 * Page-side: the first username a site suggests beside the box `selector` once it refuses one
 * (edX's "Suggested: jdoe12 jdoe_7 ..." buttons): a button or link of one word in the nearest box
 * around it, up to four levels up, whose words say "suggested" or "suggestions". Tagged for
 * clicking, or null.
 */
const SUGGESTED_USERNAME = (selector: string) => `(() => {
  ${DEEP}
  const el = deepOne(${JSON.stringify(selector)});
  for (let box = el?.parentElement, i = 0; box && i < 4; box = box.parentElement, i++) {
    if (!/\\bsuggest(ed|ions?)\\b/i.test(box.innerText || "")) continue;
    const pick = [...box.querySelectorAll("button, [role=button], a, [class*=suggest i]")]
      .find(c => c !== el && !c.contains(el) && c.getClientRects().length > 0 && /^[\\w.@+-]{2,40}$/.test((c.innerText || "").trim()) && !/^suggest/i.test((c.innerText || "").trim()));
    if (!pick) return null;
    pick.dataset.pqId ??= "pq" + Math.random().toString(36).slice(2, 10);
    return { pqId: pick.dataset.pqId, text: pick.innerText.trim() };
  }
  return null;
})()`;

/**
 * Takes the first username the site suggests for a box it refused the profile's for (see
 * SUGGESTED_USERNAME): clicked, as a person would, and filled once the box shows it. Returns the
 * username taken, or null. The log never holds it.
 */
async function takeSuggestedUsername(ctx: AdapterContext, field: PageField, redact: (s: string) => string): Promise<string | null> {
  try {
    const suggested = await ctx.cdp.evaluate<{ pqId: string; text: string } | null>(SUGGESTED_USERNAME(sel(field.pqId)));
    if (!suggested) return null;
    await ctx.cdp.click(sel(suggested.pqId));
    await ctx.cdp.sleep(500);
    // A suggestion that only shows the name is typed in, as the site offers it.
    if ((await readValue(ctx.cdp, field.pqId)) !== suggested.text) await ctx.cdp.fill(sel(field.pqId), suggested.text, { keyByKey: true });
    if ((await readValue(ctx.cdp, field.pqId)) !== suggested.text) return null;
    ctx.log(msg("{field}: the site turned your username down, so it takes the first one the site suggests", { field: redact(fieldName(field)) }));
    return suggested.text;
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    return null;
  }
}

/**
 * What a site drew into its form's labels as it turned the create button down, box by box, as a
 * hand-off says it: ' For "First name" it says: Required.' Read from each box whose label grew
 * between the page as it was sent (`before`) and as it stayed (`after`).
 */
function drawnInto(before: PageScan, after: PageScan, redact: (s: string) => string): string[] {
  const was = new Map(before.fields.map((f) => [fieldKey(f, before.fields), f]));
  const said: string[] = [];
  for (const field of after.fields) {
    const old = was.get(fieldKey(field, after.fields));
    if (!old || field.group || old.label === field.label) continue;
    const grown = old.label && field.label.includes(old.label) ? field.label.replace(old.label, "").trim() : "";
    if (!grown || grown.length > 120) continue;
    said.push(` ${msg("For \"{field}\" it says: {said}", { field: redact(fieldName(old)), said: `${redact(grown)}${/[.!?]$/.test(grown) ? "" : "."}` })}`);
  }
  return [...new Set(said)].slice(0, 4);
}

/**
 * Page-side: the boxes the page flags as wrong (aria-invalid), shown or not, each with its name
 * and what the page ties to it as its error (aria-errormessage, aria-describedby), read whether it
 * shows or not: a box inside a folded section can hold up its form without a word on screen.
 */
const FLAGGED = `(() => {
  ${DEEP}
  const words = n => (n?.textContent || "").trim().replace(/\\s+/g, " ");
  const out = [];
  for (const el of deepAll('input, select, textarea, [role="checkbox"], [role="radio"], [role="combobox"], [role="textbox"]')) {
    if (el.getAttribute("aria-invalid") !== "true" || el.type === "hidden") continue;
    const name = words(el.labels?.[0]) || (el.getAttribute("aria-label") ?? "").trim() || el.name || el.id;
    const said = [...new Set([el.getAttribute("aria-errormessage"), el.getAttribute("aria-describedby")].join(" ").split(/\\s+/).filter(Boolean))]
      .map(id => words(byId(el, id))).filter(Boolean).join(" ");
    if (name && said && !out.some(o => o.name === name)) out.push({ name, said });
  }
  return out.slice(0, 4);
})()`;

/**
 * What the site says on the boxes it flags once a click left its page where it was (FLAGGED), as
 * sentences for a hand-off: ' For "Email" it says: ...' each. Barclays' storefront draws its
 * errors under each box, tied to it by aria-describedby, with no alert to read them by, and its
 * electronic delivery box can sit unticked in a folded section, so nothing on screen says why.
 * Not one whose words would file the hand-off under another need (needOf: a "Zip code" box's
 * error read as an emailed code), as the run's own words say what it needs.
 */
async function flaggedSays(ctx: AdapterContext, redact: (s: string) => string): Promise<string> {
  try {
    const flagged = await ctx.cdp.evaluate<Array<{ name: string; said: string }>>(FLAGGED);
    const cut = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n).replace(/\s+\S*$/, "")} (...)`);
    return flagged.map(({ name, said }) => {
      const text = cut(redact(said), 200);
      return ` ${msg("For \"{field}\" it says: {said}", { field: cut(redact(name), 100).replace(/[\s.*]+$/, ""), said: `${text}${/[.!?)]$/.test(text) ? "" : "."}` })}`;
    }).filter((sentence) => needOf(sentence) === "review").join("");
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    return "";
  }
}

/** What the site says about a box it refused, cut short and with profile values taken out. */
async function siteMessage(ctx: AdapterContext, field: PageField, redact: (s: string) => string): Promise<string> {
  try {
    const said = redact(await ctx.cdp.evaluate<string>(SITE_MESSAGE(sel(field.pqId))));
    return said.length <= 200 ? said : `${said.slice(0, 200).replace(/\s+\S*$/, "")} (...)`;
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    return "";
  }
}

/**
 * Page-side: what the page announces as its alerts and errors, shown: role=alert and live
 * regions, and boxes its site names as errors (Zen Cart's and osCommerce's "messageStackError",
 * Magento's "message-error", BigCommerce's "alertBox--error", Bootstrap's "invalid-feedback"), of
 * 10 to 300 characters, holding no field.
 */
const ALERTS = `(() => {
  ${DEEP}
  const shown = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  const textOf = el => (el.innerText || "").trim().replace(/\\s+/g, " ");
  const found = deepAll('[role=alert], [aria-live=assertive], [aria-live=polite], [class*="error" i], [class*="alert-danger" i], [class*="invalid-feedback" i]')
    .filter(el => shown(el) && !el.matches(${JSON.stringify(HOLDS_VALUE)}) && !el.querySelector(${JSON.stringify(HOLDS_VALUE)}) && textOf(el).length >= 10 && textOf(el).length <= 300)
    .map(textOf);
  return [...new Set(found)];
})()`;

/** What the page newly announces since `before` (ALERTS), joined, with profile values taken out. */
async function newAlerts(ctx: AdapterContext, before: readonly string[], redact: (s: string) => string): Promise<string> {
  try {
    const now = await ctx.cdp.evaluate<string[]>(ALERTS);
    const fresh = now.filter((t) => !before.includes(t)).slice(0, 2).map((t) => redact(t).replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "<email>"));
    return fresh.join(" ");
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    return "";
  }
}

/**
 * Why a click since `at` left the page where it was, for kit helpers that click on their own
 * (enterEmail): what the page newly announces since `alertsBefore` (alertsNow), what the site's
 * replies say, and a bot manager's refusal among them; the replies' line goes to the log.
 */
export async function whyItStayed(ctx: AdapterContext, at: number, alertsBefore: readonly string[], what: string): Promise<{ said: string; blocked: string }> {
  const redact = redactor(ctx.profile);
  const answer = await repliesSince(ctx, at, redact);
  if (answer.line) ctx.log(msg("The site answered \"{button}\" with {@line}", { button: what, line: answer.line }));
  const alert = await newAlerts(ctx, alertsBefore, redact);
  return { said: alert || answer.said, blocked: answer.blocked };
}

/** The alerts showing now (ALERTS), to tell what a click adds. */
export function alertsNow(ctx: AdapterContext): Promise<string[]> {
  return ctx.cdp.evaluate<string[]>(ALERTS).catch((err) => {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    return [];
  });
}

/** Wording in a site's reply that turns a form down as a bot: a CAPTCHA or bot score failed. */
/** What a bot manager's 403 or 429 says, when it says anything. */
const BLOCK_REPLY = /^(access denied|forbidden|403 forbidden|request blocked|blocked|too many requests|unauthorized request)\b/i;

const BOT_REPLY = /\b(re)?captcha\b|\bhcaptcha\b|\bbot (detected|score)\b|\bnot a robot\b|\bverify (that )?you are (a )?human\b|\bsuspicious (activity|request)\b|\bautomated (requests?|traffic)\b/i;

/**
 * What the site's own requests got back since `at` (AdapterContext.replies), when a click left the
 * page where it was: the line for the log (describeReplies), what the replies say (their `said`),
 * and the replies themselves. Profile values are taken out.
 */
async function repliesSince(ctx: AdapterContext, at: number, redact: (s: string) => string): Promise<{ line: string; said: string; replies: SiteReply[]; blocked: string; made: string }> {
  const none = { line: "", said: "", replies: [], blocked: "", made: "" };
  if (!ctx.replies) return none;
  try {
    const replies = await ctx.replies(at);
    const email = (s: string) => redact(s).replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "<email>");
    const said = [...new Set(replies.map((r) => r.said).filter(Boolean))].map(email).join("; ");
    // A bot manager's refusal: a failed CAPTCHA or bot score in words, or a 403 or 429 that says
    // only that (Ashley's bare 403, Choice Hotels' "Access Denied").
    const refusal = replies.find((r) => (r.status === 403 || r.status === 429) && (!r.said || BLOCK_REPLY.test(r.said)));
    const blocked = BOT_REPLY.test(said) ? said : refusal ? (refusal.said ? email(refusal.said) : `a bare ${refusal.status}`) : "";
    // A reply that shows the account made (replyMade), as the log tells it.
    const made = replies.find((r) => r.made);
    return { line: email(describeReplies(replies)), said, replies, blocked, made: made ? email(`${made.method} ${made.url} ${made.status}`) : "" };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    return none;
  }
}

/**
 * Whether a question the run couldn't answer gets one more try, on the next scan: the site
 * replaced its box as it was answered (Kohl's re-renders its form as it finishes loading, late
 * under load), and the next scan finds the new one by its name; or the box kept nothing typed
 * into it, as Madewell's do while the page is still starting up.
 */
async function worthAnotherTry(ctx: AdapterContext, field: PageField, redact: (s: string) => string): Promise<boolean> {
  const state = await ctx.cdp.evaluate<"gone" | "empty" | "kept">(`(el => !el ? "gone" : el.matches("input, textarea") && el.type !== "checkbox" && el.type !== "radio" && el.value === "" ? "empty" : "kept")(${query(sel(field.pqId))})`);
  if (state === "gone") ctx.log(msg("{field}: the site replaced the box, answering it again", { field: redact(fieldName(field)) }));
  else if (state === "empty" && field.control === "text" && !field.custom) ctx.log(msg("{field}: the box kept nothing typed into it, trying again", { field: redact(fieldName(field)) }));
  else return false;
  return true;
}

/**
 * Sign-ups only: empties an optional box the run typed into but couldn't fill, rather than leave
 * the site holding part of an answer it flags invalid (H&M's optional birth date boxes). A value
 * the site had there before stays.
 */
async function emptyOptional(ctx: AdapterContext, field: PageField, redact: (s: string) => string): Promise<void> {
  try {
    const shown = await readValue(ctx.cdp, field.pqId);
    if (shown === "" || shown === field.value) return;
    await ctx.cdp.fill(sel(field.pqId), "");
    ctx.log(msg("{field}: the site doesn't require it, so it is left empty", { field: redact(fieldName(field)) }));
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    ctx.log(msg("{field}: couldn't empty it ({problem})", { field: redact(fieldName(field)), problem: err instanceof Error ? err.message : String(err) }));
  }
}

/**
 * Empties a box that refused the saved password, unless it holds exactly that: whatever else the
 * site made of it (cut short, reshaped) must never become the account's password. The box then
 * goes to the user, as an account's password does when it fails, unless fillSteps tries another
 * saved password that fits what the site says.
 */
async function emptyRefusedPassword(ctx: AdapterContext, field: PageField, redact: (s: string) => string): Promise<void> {
  try {
    const shown = await readValue(ctx.cdp, field.pqId);
    if (shown === "" || shown === ctx.profile.accountPassword) return;
    await ctx.cdp.fill(sel(field.pqId), "");
    ctx.log(msg("{field}: emptied what the box made of your saved password, for you to fill", { field: redact(fieldName(field)) }));
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    ctx.log(msg("{field}: couldn't empty it ({problem})", { field: redact(fieldName(field)), problem: err instanceof Error ? err.message : String(err) }));
  }
}

/**
 * Answers every recognised question on the current page, including ones that
 * appear only after earlier answers (e.g. "Last name" after "First name", or
 * city and ZIP after an address pick), rescanning until nothing new shows up.
 * Unanswerable required questions are judged on the page's final state.
 */
async function fillPage(ctx: AdapterContext, redact: (s: string) => string, rules: StepRules, refusedBefore: ReadonlySet<string> = new Set(), keepTicked: ReadonlySet<string> = new Set()): Promise<{
  recognised: number;
  filled: number;
  unknown: string[];
  pending: string[];
  fields: PageShape["fields"];
  /** Multiple-choice questions left unanswered, whose answers the user gives are saved. */
  asked: PageField[];
  /** Boxes that wouldn't take the profile's answer, by field key. */
  failedKeys: Set<string>;
  /** Required questions handed to the user that are site questions: none of the profile's, or saved answers the site turned down. */
  open: AskedQuestion[];
  /** Marketing boxes the site had ticked and the run unticked, by field key. */
  unticked: Map<string, PageField>;
  /** Password boxes that wouldn't take the saved password, by field key, and what the site said about them. */
  passwordRefused: { keys: string[]; said: string };
  /** A username the site suggested in place of the profile's, which the run took. */
  usernameTaken: string | null;
  /** Questions left to the user only as the profile has no SSN or date of birth: which, and their names as `unknown` and `pending` have them. */
  missing: Array<{ field: OptionalField; name: string }>;
}> {
  const seen = new Set<string>();
  const failed = new Set<string>();
  /** What the site said about answers it refused, by field key. */
  const refused = new Map<string, string>();
  /** Saved site answers the site turned down, and why, by field key: what it said, or what didn't fit. */
  const siteRefused = new Map<string, { why: string; said: boolean }>();
  /** Questions answered once more on a later scan (see worthAnotherTry). */
  const retried = new Set<string>();
  /** Questions answered, by field key: one the site empties again gets one more answer. */
  const filledKeys = new Set<string>();
  /** Questions we recognise but have no profile answer for, by field key. */
  const pending = new Map<string, string>();
  const fields: PageShape["fields"] = [];
  const unticked = new Map<string, PageField>();
  const passwordRefused = { keys: [] as string[], said: "" };
  /** A username the site suggested and the run took, in place of the profile's (takeSuggestedUsername). */
  let usernameTaken: string | null = null;
  let recognised = 0;
  let filled = 0;
  const { form } = rules;
  const rescan = async () => withoutActionTiles(rules.signUp ? inActionForm(withoutSignIn(await scanPage(ctx.cdp, form, rules.newPassword)), [rules.next, rules.submit]) : await scanPage(ctx.cdp, form), rules);
  let scan = await rescan();
  /** Times the site drew the step's boxes anew partway through a round (see below). */
  let redraws = 0;
  for (let round = 0; round < 6; round++) {
    let acted = 0;
    /** The box about to be answered is gone: the site drew the step anew, so the scan is stale. */
    let redrawn = false;
    for (const field of scan.fields) {
      const key = fieldKey(field, scan.fields);
      if (seen.has(key)) continue;
      // Delta's contact step draws all its boxes anew as its country or state is picked: every
      // box after one would be waited for in vain, and lose its one more try. The step is read
      // again first, and its boxes answered as they are now.
      // So has a box whose tag a copy of it now carries too (see SCAN): read again, it is tagged anew.
      if (redraws < 8 && !(await ctx.cdp.evaluate<boolean>(`(() => { ${DEEP} return deepAll(${JSON.stringify(sel(field.pqId))}).length === 1; })()`))) {
        redrawn = true;
        break;
      }
      seen.add(key);
      const members = field.group ? scan.fields.filter((f) => f.group === field.group) : [field];
      const { question, answer, kept, site, bundled } = planFor(field, ctx, rules, keepTicked.has(key));
      if (kept && field.checked && !retried.has(key)) {
        ctx.log(`${redact(fieldName(field))}: ${kept === "required"
          ? "a marketing box the site requires, so it stays ticked"
          : "a marketing box that may be required (it agrees to more than marketing), so it is left as the site has it"}`);
      }
      if (!retried.has(key)) fields.push({
        control: field.control,
        inputType: field.inputType,
        label: redact(members.map((f) => f.label).join(" / ")),
        question: redact(field.question),
        name: field.name,
        required: field.required,
        combobox: field.combobox,
        options: field.control === "select" ? field.options.map((o) => o.text) : undefined,
        matched: question,
      });
      if (question && !answer && !isAnswered(field, scan.fields)) pending.set(key, redact(fieldName(field)));
      if (!question || !answer || answer.kind === "leave") continue;
      // A box that wouldn't take the profile's answer and that the user has filled since, during
      // the hand-off (a username of their own where the saved one was taken): theirs stays.
      if (refusedBefore.has(key) && field.control === "text" && field.value !== "") {
        ctx.log(msg("{field}: keeping what you filled in", { field: redact(fieldName(field)) }));
        // The account's password is then the user's own, none of the saved ones.
        if (question === "accountPassword") ctx.passwordTyped?.(null);
        continue;
      }
      recognised++;
      acted++;
      let ok = false;
      /** A marketing box ticked as it is about to be unticked. */
      let ticked = false;
      /** The site question whose saved answer went in, or was tried. */
      let fromSite = site;
      try {
        ticked = answer.kind === "uncheck" && (await isChecked(ctx.cdp, field.pqId));
        ok = await applyAnswer(ctx, field, scan.fields, answer);
        // None of a choice's options fits the profile's answer (ASICS has no gender for a
        // non-binary profile): the site question's saved answer, where the user gave one.
        if (!ok && !site && (field.control === "select" || field.control === "radio")) {
          fromSite = siteQuestionFor(ctx, field);
          const saved = fromSite && answerOf(fromSite);
          if (saved) ok = await applyAnswer(ctx, field, scan.fields, saved);
        }
      } catch (err) {
        // A page that fights one answer (e.g. a covered control) shouldn't end the run.
        if (err instanceof DOMException && err.name === "AbortError") throw err;
        ctx.log(`${redact(fieldName(field))}: ${err instanceof Error ? err.message : String(err)}`);
        // Attentive's offer frame can open partway through the page, over it, and take the focus
        // (Aeropostale's): closed, where it shows, and the answer given once more.
        if (err instanceof Error && /keyboard focus|off screen or covered/.test(err.message) && (await closeOfferPopup(ctx, 0))) {
          ok = await applyAnswer(ctx, field, scan.fields, answer).catch((again) => {
            if (again instanceof DOMException && again.name === "AbortError") throw again;
            return false;
          });
        }
      }
      if (!ok && field.tile) {
        // A row of tiles is read as a question only by its looks: one whose choices don't fit stays as it is.
        ctx.log(msg("{field}: none of its choices fits your profile, so it is left", { field: redact(fieldName(field)) }));
        recognised--;
        continue;
      }
      if (ok) {
        filled++;
        filledKeys.add(key);
        if (answer.kind === "text" && isSavedPassword(ctx, answer.text)) ctx.passwordTyped?.(ctx.passwordVariant ?? "main");
        if (fromSite) ctx.log(msg("{field}: filled from your answer under Profile > Site questions", { field: redact(fieldName(field)) }));
        if (bundled) ctx.log(msg("{field}: a box the site requires that agrees to its terms and also signs up for marketing, so it is ticked", { field: redact(fieldName(field)) }));
        if (ticked) {
          unticked.set(key, field);
          ctx.log(msg("{field}: an optional marketing box the site had ticked, so it is unticked", { field: redact(fieldName(field)) }));
        }
      } else if (!retried.has(key) && (await worthAnotherTry(ctx, field, redact))) {
        retried.add(key);
        seen.delete(key);
        recognised--;
      } else if (fromSite) {
        // The site turned the saved answer down: it is unanswered again, with what the site said.
        const said = await siteMessage(ctx, field, redact);
        const why = said || (fromSite.control === "choice" ? msg("none of its options is \"{answer}\"", { answer: redact(fromSite.answer) }) : msg("it didn't take \"{answer}\"", { answer: redact(fromSite.answer) }));
        siteRefused.set(key, { why, said: !!said });
        ctx.log(said ? msg("Couldn't fill \"{field}\" with your answer under Profile > Site questions (the site says: {said})", { field: redact(fieldName(field)), said }) : msg("Couldn't fill \"{field}\" with your answer under Profile > Site questions ({@why})", { field: redact(fieldName(field)), why }));
        failed.add(key);
      } else {
        // A username can be taken, or not of the site's length or characters: what the site says
        // goes with the hand-off.
        const said = question === "username" ? await siteMessage(ctx, field, redact) : "";
        // One the site suggests in its place, where it offers some (edX's).
        const suggested = question === "username" && said ? await takeSuggestedUsername(ctx, field, redact) : null;
        if (suggested) {
          usernameTaken = suggested;
          filled++;
          continue;
        }
        if (said) refused.set(key, said);
        ctx.log(said ? msg("Couldn't answer \"{field}\" from your profile (the site says: {said})", { field: redact(fieldName(field)), said }) : msg("Couldn't answer \"{field}\" from your profile", { field: redact(fieldName(field)) }));
        failed.add(key);
        if (answer.kind === "text" && isSavedPassword(ctx, answer.text)) {
          // What the site says can name its rule, for another saved password to fit (fillSteps).
          passwordRefused.said ||= await siteMessage(ctx, field, redact);
          passwordRefused.keys.push(key);
          await emptyRefusedPassword(ctx, field, redact);
        } else if (rules.signUp && !field.required && !ACCOUNT_ESSENTIALS.has(question) && field.control === "text" && !field.custom && !field.segments && field.inputType !== "range") await emptyOptional(ctx, field, redact);
      }
    }
    if (redrawn) {
      redraws++;
      round--;
    } else if (!acted) break;
    await waitForSettledPage(ctx.cdp, null, 4000, form);
    scan = await rescan();
    // A list the run filled that the site emptied again since (Credit One's State, as later boxes
    // are typed) is answered once more.
    for (const field of scan.fields) {
      const key = fieldKey(field, scan.fields);
      if (field.control === "select" && !field.custom && filledKeys.has(key) && !retried.has(key) && !isAnswered(field, scan.fields)) {
        ctx.log(msg("{field}: the site emptied it again, so it is answered again", { field: redact(fieldName(field)) }));
        retried.add(key);
        seen.delete(key);
        filledKeys.delete(key);
        recognised--;
        filled--;
      }
    }
  }

  const unknown: string[] = [];
  const asked: PageField[] = [];
  const open: AskedQuestion[] = [];
  const missing = new Map<string, { field: OptionalField; name: string }>();
  const judged = new Set<string>();
  for (const field of scan.fields) {
    const key = fieldKey(field, scan.fields);
    if (judged.has(key)) continue;
    judged.add(key);
    // Never handed to the user: a row of tiles may be no question at all.
    if (field.tile) continue;
    // Named as the page shows it now: Regions' "Confirm Income: $ ..." repeats the income typed.
    if (pending.has(key)) pending.set(key, redact(fieldName(field)));
    const answered = isAnswered(field, scan.fields);
    const { question, answer } = planFor(field, ctx, rules, keepTicked.has(key));
    const known = question !== null && answer !== null;
    // Unanswered as the profile has no SSN or date of birth: the reason names it, and no site question is listed for it.
    const lacks = answered ? null : missingFor(question, ctx.profile);
    if (lacks && (field.required || pending.has(key))) missing.set(key, { field: lacks, name: redact(fieldName(field)) });
    // A sign-up goes on without an optional field it couldn't fill: the account doesn't need it.
    const needed = field.required || (rules.signUp ? question !== null && ACCOUNT_ESSENTIALS.has(question) : !answered);
    if (failed.has(key) ? needed : !known && field.required && !answered) {
      const said = refused.get(key);
      const site = siteRefused.get(key);
      // A list of states without the profile's (Truist's, of the states it serves): the site isn't
      // open to the user's state, which no answer under Profile > Site questions changes.
      const notServed = failed.has(key) && question === "state" && (field.control === "select" || field.control === "radio");
      const named = redact(fieldName(field));
      unknown.push(notServed ? msg("{field} (the site doesn't list your state, so it may not be open to where you live)", { field: named })
        : said ? msg("{field} (the site says: {said})", { field: named, said })
        : site ? (site.said ? msg("{field} (the site says: {said})", { field: named, said: site.why }) : msg("{field} (your saved answer: {@why})", { field: named, why: site.why }))
        : named);
      // A site question: one no question here answers, one the site's own rules leave to the user,
      // one whose options don't fit the profile's answer, or one whose saved answer was turned down.
      const own = answer === null && !!rules.questions?.some((q) => q.id === question);
      const unfit = failed.has(key) && (field.control === "select" || field.control === "radio") && !ACCOUNT_ESSENTIALS.has(question ?? "") && !notServed;
      if (!answered && !lacks && (siteRefused.has(key) || question === null || own || unfit)) {
        const q = await askedQuestion(ctx, field, scan.fields, redact, siteRefused.get(key)?.why);
        if (q) open.push(q);
      }
    }
    if (!answered && answer === null && (field.control === "radio" || field.control === "select")) asked.push(field);
  }
  return { recognised, filled, unknown: [...new Set(unknown)], pending: [...new Set(pending.values())], fields, asked, failedKeys: failed, unticked, open, passwordRefused, usernameTaken, missing: [...missing.values()] };
}

/**
 * The page once its buttons have names again: a site can draw a button anew as its form changes,
 * without its name for a moment (Shopify's icon-only Continue loses its aria-label as the email is
 * typed or a box unticked), and a page read then has no Continue, only the create button. Read
 * again for up to 2 s; a button that never has a name is left as it is.
 */
async function scanNamed(cdp: Cdp, form?: string): Promise<PageScan> {
  let scan = await scanPage(cdp, form);
  for (let tries = 0; tries < 10 && scan.buttons.some((b) => !b.text); tries++) {
    await cdp.sleep(200);
    scan = await scanPage(cdp, form);
  }
  return scan;
}

/** `ctx` answering with `username` as the profile's username: one the site suggested and the run took. */
function withUsername(ctx: AdapterContext, username: string): AdapterContext {
  return { ...ctx, profile: { ...ctx.profile, username } };
}

/**
 * Walks a multi-step form: answers recognised questions from the profile,
 * hands unknown required ones to the user, and clicks only `rules.next`
 * buttons. Stops without submitting on the final step (a submit button and
 * no Next), on results or offer pages, and on pages it can't act on. Sign-ups
 * (`rules.signUp`) are one exception: their final step is submitted. A YOLO run's prequalification
 * (ctx.prequalSubmit) is the other: its final step is submitted where its page says the check is a
 * soft pull, and the page that follows read for how it came out (submitPrequal). A sign-up whose email
 * the site already knows stops on the sign-in page it shows instead. A sign-up whose site turns
 * the saved password down, without a rule of its own declared (withPasswordRule), is filled once
 * more with the next saved password that fits the rule the site states (nextPassword), if any.
 */
/**
 * The run and rules fillSteps goes by, whatever it was called with: what is never submitted stays
 * so, here, in the engine that ships with the sites, so no run's settings (an older app's
 * included) can submit it.
 * - A hard-pull application, said by the site's rules or the run's: nothing that submits, creates
 *   or asks for anything is allowed, whatever else the rules or run say.
 * - A review-only rate check (StepRules.reviewOnly): the run may not submit it (allowSubmit,
 *   prequalSubmit), and its rules may not make it a sign-up or a quote, which click their final
 *   button, nor go on through an account step by themselves.
 */
export function runGuard(ctx: AdapterContext, rules: StepRules): { ctx: AdapterContext; rules: StepRules; hardPull: boolean; reviewOnly: boolean } {
  const hardPull = !!(rules.hardPull || ctx.hardPull);
  if (hardPull) {
    return { ctx: { ...ctx, hardPull: true, allowSubmit: false, prequalSubmit: undefined }, rules: { ...rules, hardPull: true, signUp: undefined, quote: undefined }, hardPull, reviewOnly: false };
  }
  if (rules.reviewOnly) {
    return { ctx: { ...ctx, allowSubmit: false, prequalSubmit: undefined }, rules: { ...rules, reviewOnly: true, signUp: undefined, quote: undefined, account: undefined }, hardPull, reviewOnly: true };
  }
  return { ctx, rules, hardPull, reviewOnly: false };
}

export async function fillSteps(ctx: AdapterContext, rules: StepRules): Promise<FillOutcome> {
  const guarded = runGuard(ctx, rules);
  const { hardPull, reviewOnly } = guarded;
  ({ ctx, rules } = guarded);
  const resultsPage = rules.resultsPage ?? DEFAULT_RESULTS_PAGE;
  const isNext = (b: PageScan["buttons"][number], page: PageScan) =>
    rules.next.test(b.text) && !rules.createPage?.test(page.url) && (!rules.nextOnlyAt || rules.nextOnlyAt.test(page.url))
    && (!rules.nextOnlyIfText || rules.nextOnlyIfText.test(page.text));
  const isSubmit = (b: PageScan["buttons"][number], page: PageScan) =>
    rules.submit.test(b.text) && (!rules.createPage || rules.createPage.test(page.url)) && (!rules.submitOnlyIfText || rules.submitOnlyIfText.test(page.text));
  const redact = redactor(ctx.profile);
  const { form, blockers } = rules;
  const saysAccountExists = (text: string, global: RegExp) => global.test(text) || !!rules.existingAccount?.test(text);
  let page = 1;
  /** The page the user last worked on during a hand-off: it may be advanced even if nothing was recognised. */
  let handedOff: string | null = null;
  /** The page found empty and given time to load once, before it counts as one to stop on. */
  let waitedOnEmpty = 0;
  /** Boxes that wouldn't take the profile's answer, by the page they are on: what the user fills there stays. */
  const refused = new Map<string, Set<string>>();
  /** Marketing boxes ticked again because the site wouldn't go on without them, by field key. */
  const keepTicked = new Set<string>();
  /** How often the page was filled again for marketing boxes the site ticked again, and which page. */
  let refills = { page: 0, count: 0 };
  /** Whether the run has clicked a button that moves the sign-up on (see StepRules.signedInAt). */
  let movedOn = false;
  /** The saved passwords typed on this site: one it turned down isn't typed again. */
  const typedPasswords = new Set<PasswordVariant>([ctx.passwordVariant ?? "main"]);
  let passwordRetried = false;
  /** Whether the run has taken a username the site suggested once a create click was turned down. */
  let usernameSuggested = false;
  /** The form a create click left redrawn and the run filled again (see the create step), so it is filled again only once. */
  let refilledAt: string | null = null;
  /** How many answers the run has given on every page so far (see nothingFilled). */
  let filledInRun = 0;
  /** How many create clicks the site has answered by keeping its create page showing (CREATE_TRIES). */
  let createStayed = 0;
  /**
   * Once per run, on a sign-up without a declared password rule: goes on with the next saved
   * password that fits the rule the site states as it turns the typed one down. True if there is one.
   */
  const tryNextPassword = (said: string): boolean => {
    if (!rules.signUp || passwordRetried || ctx.passwordRule || !said || !ctx.profile.accountPassword) return false;
    const saved = savedPasswords(ctx);
    const next = nextPassword(saved, typedPasswords, said);
    const turnedDown = nameOf(ctx.passwordVariant ?? "main");
    if (!next) {
      if (saved.length > 1 && ruleFromMessage(said)) ctx.log(msg("The site turned down {@password} (it says: {said}), and none of your other saved passwords fits that", { password: turnedDown, said }));
      return false;
    }
    passwordRetried = true;
    typedPasswords.add(next.variant);
    ctx.log(msg("The site turned down {@password} (it says: {said}), so trying {@next}", { password: turnedDown, said, next: nameOf(next.variant) }));
    ctx = withPassword(ctx, saved, next);
    return true;
  };
  // Sites keep rendering after their first content appears; read the form once it is complete.
  await waitForSettledPage(ctx.cdp, null, 10_000, form);

  // Each pass either advances a page or waits on the user, so bound passes rather than pages.
  passes: for (let pass = 1; pass <= (rules.maxSteps ?? 15) * 2; pass++) {
    // The page before was done with, the next not begun: where a run may end without leaving a form half done.
    ctx.checkpoint?.();
    await handOffIfBlocked(ctx, blockers);
    // Attentive's text-offers frame takes the keyboard focus from the form whenever it opens
    // (La-Z-Boy's, Gap's, a few seconds in): closed before every step, as the sites that open it
    // early already do themselves.
    await closeOfferPopup(ctx, 0);
    await closeCover(ctx, form, [rules.next, rules.submit]);
    let scan = await scanPage(ctx.cdp, form);
    if (rules.beforePage) {
      await rules.beforePage(ctx, scan);
      scan = await scanPage(ctx.cdp, form);
    }
    // A Next or submit button means a form step, whatever marketing copy says; results pages
    // have neither.
    const formStep = scan.buttons.some((b) => isNext(b, scan) || isSubmit(b, scan));
    if (!formStep && resultsPage.test(scan.text)) {
      ctx.recordPage?.({ page, url: scan.url, fields: [], buttons: scan.buttons.map((b) => redact(b.text)) });
      ctx.log(msg("Page {page}: results are showing, stopping here", { page }));
      return "results-page";
    }
    if (rules.signUp && rules.signedInAt?.test(scan.url)) {
      ctx.recordPage?.({ page, url: scan.url, fields: [], buttons: scan.buttons.map((b) => redact(b.text)) });
      const made = movedOn || !!ctx.email?.typedAt;
      ctx.log(made ? msg("Page {page}: the site shows the new account, signed in", { page }) : msg("Page {page}: the site shows its account, already signed in, so there is nothing to create", { page }));
      return made ? "submitted" : "existing-account";
    }
    // Before filling: a sign-in page would otherwise get the saved password typed into it.
    const signInShowing = rules.signUp && !!rules.existingAccountAt && (await isShown(ctx.cdp, rules.existingAccountAt));
    if (rules.signUp && (signInShowing || (!formStep && saysAccountExists(scan.text, EXISTING_ACCOUNT)))) {
      ctx.recordPage?.({ page, url: scan.url, fields: [], buttons: scan.buttons.map((b) => redact(b.text)) });
      ctx.log(msg("Page {page}: the site already has an account for this email, so there is nothing to create", { page }));
      return "existing-account";
    }
    // A test run of a hard-pull application stops before it types anything on a step that may send it.
    if (hardPull && ctx.testRun) {
      const why = await applicationStepAt(ctx, rules, scan, isNext, isSubmit);
      if (why) {
        ctx.recordPage?.({ page, url: scan.url, fields: [], buttons: scan.buttons.map((b) => redact(b.text)) });
        ctx.log(msg("Page {page}: test mode: stopped before filling the application's step that may send it, as {@why}", { page, why: redact(why) }));
        return "final-step";
      }
    }
    const loaded = await loadedAt(ctx.cdp);
    const refusedHere = refused.get(scan.signature) ?? new Set<string>();
    const { recognised, filled, unknown, pending, fields, asked, failedKeys, unticked, open, passwordRefused, usernameTaken, missing: lacking } = await fillPage(ctx, redact, rules, refusedHere, keepTicked);
    filledInRun += filled;
    // The rest of the run answers with the username the site suggested and the run took.
    if (usernameTaken) ctx = withUsername(ctx, usernameTaken);
    refused.set(scan.signature, new Set([...refusedHere, ...failedKeys]));
    // A page the site loads again while it is being filled (Michael Kors' create page, a few
    // seconds in) has lost what was typed, and what beforePage did to it: it is filled again.
    if ((await loadedAt(ctx.cdp)) !== loaded) {
      ctx.log(msg("Page {page}: the site loaded the page again while it was being filled, filling it again", { page }));
      continue;
    }
    // Its password boxes take the next saved password as the page is filled again.
    if (passwordRefused.keys.length && tryNextPassword(passwordRefused.said)) {
      refused.set(scan.signature, new Set([...refusedHere, ...failedKeys].filter((key) => !passwordRefused.keys.includes(key))));
      continue;
    }
    // Whatever the user picks for questions the profile can't answer is saved for next time. A
    // site question also goes under Profile > Site questions, for the user to answer there once.
    const handOff = async (reason: string) => {
      const listing = open.length > 0 && !!ctx.recordQuestions && reason.includes("It needs ");
      if (listing) await ctx.recordQuestions!(open);
      await ctx.handOff(listing ? withSiteQuestions(reason, open, open.length === unknown.length) : reason);
      await learnAnswers(ctx, asked, form);
    };
    // Password boxes left empty as none of the saved passwords fits the site's rule (withPasswordRule)
    // say so, with the rule (Unity by Hard Rock's), not as boxes the profile has nothing for.
    const rule = ctx.passwordRule && !ctx.profile.accountPassword && savedPasswords(ctx).length ? ctx.passwordRule : null;
    const unfit = rule ? ` ${msg("{rule}, and none of your saved passwords is one, so choose one for this site.", { rule })}` : "";
    const missing = pending.length ? ` ${rule ? msg("Your profile has no answer for: {questions} {rule}, and none of your saved passwords is one, so choose one for this site.", { questions: listed(pending), rule }) : msg("Your profile has no answer for: {questions}", { questions: listed(pending) })}` : "";
    /** The hand-off for fields only the user can fill: one the profile has no SSN or date of birth for named as such, first. */
    const needs = (names: string[]) => {
      const lacked = lacking.filter((m) => names.includes(m.name));
      const others = names.filter((name) => !lacked.some((m) => m.name === name));
      if (!lacked.length) return msg("{@needs}{@unfit} Then click Continue in the sidebar.", { needs: needsFilling(names), unfit });
      return missingHandOff(lacked.map((m) => m.field), others.length ? needsFilling(others) : "");
    };
    // A button that stays greyed out, or goes away, once marketing boxes are unticked may need
    // them ticked: a box the site requires is never left unticked, so they are ticked again as the
    // page is filled again. True when there were any.
    const tickAgain = (why: string) => {
      const again = [...unticked].filter(([key]) => !keepTicked.has(key));
      for (const [key, field] of again) {
        keepTicked.add(key);
        ctx.log(msg("{field}: {@why} with it unticked, so it is ticked again", { field: redact(fieldName(field)), why }));
      }
      return again.length > 0;
    };
    // A sign-up's terms box left unticked, as the site doesn't mark it required or words it so
    // that no question knows it, can be what its button waits for (TERMS_BOX): ticked as the page
    // is filled again, as creating the account agrees to the terms. True when there were any.
    const termsWaitedFor = async (why: string) => {
      if (!rules.signUp) return false;
      const now = inActionForm(withoutSignIn(await scanPage(ctx.cdp, form, rules.newPassword)), [rules.next, rules.submit]);
      const boxes = now.fields.filter((f) => f.control === "checkbox" && !f.checked && TERMS_BOX.test(f.haystack) && !NOT_TERMS.test(f.haystack)
        && !keepTicked.has(fieldKey(f, now.fields)) && planFor(f, ctx, rules).answer?.kind !== "uncheck");
      for (const field of boxes) {
        keepTicked.add(fieldKey(field, now.fields));
        ctx.log(msg("{field}: {@why} with this terms box unticked, so it is ticked", { field: redact(fieldName(field)), why }));
      }
      return boxes.length > 0;
    };
    // Answers can reveal more questions and buttons, so judge the page as it is now.
    scan = await scanNamed(ctx.cdp, form);
    const shape: PageShape = { page, url: scan.url, fields, buttons: scan.buttons.map((b) => redact(b.text)) };
    const next = scan.buttons.find((b) => isNext(b, scan));
    const submitShowing = scan.buttons.some((b) => isSubmit(b, scan));
    // A hard-pull application's step that may send it, filled now: nothing on it is clicked. What
    // the profile can't answer goes to the user, then the user reviews and submits it.
    if (hardPull) {
      const why = await applicationStepAt(ctx, rules, scan, isNext, isSubmit);
      // A form that draws its button before its boxes (Chase's application, a moment after its
      // Submit) is given a while to draw them, once, before the step is judged with nothing filled.
      if (why && recognised === 0 && waitedOnEmpty !== page) {
        waitedOnEmpty = page;
        ctx.log(msg("Page {page}: nothing to fill yet, waiting for it to load", { page }));
        await waitForSettledPage(ctx.cdp, scan.signature, 10_000, form);
        continue;
      }
      if (why) {
        ctx.recordPage?.(shape);
        ctx.log(msgn(recognised, "Page {page}: filled {filled} of {n} recognised question", "Page {page}: filled {filled} of {n} recognised questions", { page, filled }));
        const toFill = [...unknown, ...pending.filter((name) => !unknown.includes(name))];
        const captcha = ctx.captchaAtSubmit ? await blockerShowing(ctx.cdp, blockers) : "";
        if (isCaptcha(captcha)) toFill.push(theBlocker(captcha));
        ctx.log(ctx.testRun
          ? msg("Page {page}: test mode: stopped at the application's step that may send it, as {@why}", { page, why: redact(why) })
          : msg("Page {page}: this step may send the application, as {@why}, so nothing on it is clicked: it is yours to review and submit", { page, why: redact(why) }));
        if (toFill.length) await handOff(needs(toFill));
        return "final-step";
      }
    }
    // Sites that ask for an account partway (Carvana) hand that step to the user. A page
    // that also shows the submit button (Upgrade creates the account on its final step) is
    // the final step instead: it is filled like any other and the user submits it.
    const passwordField = await ctx.cdp.evaluate<boolean>(`(() => { ${DEEP} return deepAll('input[type="password"]').some(el => el.getClientRects().length > 0 && !/ssn|social|tax/i.test(el.name + el.id + (el.labels?.[0]?.innerText ?? ""))); })()`);
    if (!rules.signUp && !next && !submitShowing && handedOff !== scan.signature && (passwordField || scan.buttons.some((b) => !b.styled && ACCOUNT_WALL.test(b.text)))) {
      ctx.recordPage?.({ page, url: scan.url, fields, buttons: scan.buttons.map((b) => redact(b.text)) });
      const proceed = rules.account && ctx.profile.accountPassword && !unknown.length ? scan.buttons.find((b) => rules.account!.test(b.text)) : undefined;
      if (proceed && (!proceed.disabled || (await waitForEnabled(ctx.cdp, proceed.pqId)))) {
        ctx.log(msg("Page {page}: account step, continuing with the email and password from your profile", { page }));
        await ctx.cdp.click(sel(proceed.pqId));
        if (await waitForSettledPage(ctx.cdp, scan.signature, undefined, form)) page++;
        else {
          await handOff(msg("The site didn't move on from its account step.{@missing} Fix anything it highlighted, then click Continue in the sidebar.", { missing }));
          handedOff = scan.signature;
        }
        continue;
      }
      await handOff(msg("The site wants you to sign in or create an account. Do that in the panel, then click Continue in the sidebar."));
      handedOff = scan.signature;
      continue;
    }
    const final = !next && submitShowing;
    ctx.recordPage?.(shape);
    ctx.log(msgn(recognised, "Page {page}: filled {filled} of {n} recognised question", "Page {page}: filled {filled} of {n} recognised questions", { page, filled }));
    // A site can tick a marketing box again as it redraws its form (O'Reilly's, as later boxes
    // are filled): the page is filled again before anything is clicked, a few times at most.
    if (rules.signUp && (next || final)) {
      if (refills.page !== page) refills = { page, count: 0 };
      const scoped = inActionForm(withoutSignIn(scan), [rules.next, rules.submit]);
      const ticked = scoped.fields.filter((f) => f.checked && planFor(f, ctx, rules, keepTicked.has(fieldKey(f, scoped.fields))).answer?.kind === "uncheck");
      for (const field of ticked) {
        ctx.log(refills.count < 3 ? msg("{field}: the site ticked it again, so the page is filled again", { field: redact(fieldName(field)) }) : msg("{field}: the site ticked it again, after it was unticked three times, so it is left ticked", { field: redact(fieldName(field)) }));
      }
      if (ticked.length && refills.count++ < 3) continue;
    }

    if (final && rules.signUp) {
      // A site can look the email up as it is typed and answer on the create page itself
      // (PetSmart's "An account already exists with this email address." under its box), where
      // the create button still shows. Read once the page is filled, before anything is handed off.
      if (saysAccountExists(scan.text, EXISTING_ACCOUNT_REPLY)) {
        ctx.log(msg("Page {page}: the site already has an account for this email, so there is nothing to create", { page }));
        return "existing-account";
      }
      // Only what the site requires goes to the user. A code box can show only now (Harris
      // Teeter's, a moment after its step): it goes the code's way, from Gmail where it can.
      if (unknown.length && (await handOffIfBlocked(ctx, blockers))) continue;
      if (unknown.length) {
        await handOff(needs(unknown));
        handedOff = scan.signature;
        continue; // rescan, then submit once nothing is left
      }
      // Judged before a test run stops, so a test run stops only where a real run would click.
      const create = scan.buttons.find((b) => isSubmit(b, scan))!;
      // A create step the run typed nothing into isn't one to stop on as ready, nor to click.
      const empty = handedOff !== scan.signature ? nothingFilled(scan, create, filled, filledInRun, true, redact) : "";
      if (empty) {
        await handOff(msg("Nothing on this page was filled: {@why}. Fill it in the panel, then click Continue in the sidebar.", { why: empty }));
        handedOff = scan.signature;
        continue;
      }
      // A CAPTCHA left for the submit (ctx.captchaAtSubmit) is ticked by the user, and the create
      // button can wait for it: a test run stops here, where the user would take over.
      const captcha = ctx.captchaAtSubmit && handedOff !== scan.signature ? await blockerShowing(ctx.cdp, blockers) : "";
      if (isCaptcha(captcha)) {
        ctx.log(msg("Page {page}: {@blocker} is left for you to tick before \"{button}\"", { page, blocker: theBlocker(captcha), button: create.text }));
        if (!ctx.allowSubmit) return "final-step";
        await handOff(msg("Please tick {@blocker}, then click Continue in the sidebar, and I'll click \"{button}\".", { blocker: theBlocker(captcha), button: create.text }));
        handedOff = scan.signature;
      }
      // Before a test run stops too: "ready" there means the create button would take a click.
      if (create.disabled && !(await waitForEnabled(ctx.cdp, create.pqId))) {
        // A code box or bot check can be what the button waits for (MSC's emailed code).
        if (await handOffIfBlocked(ctx, blockers)) continue;
        if (tickAgain(msg("\"{button}\" stays greyed out", { button: create.text }))) continue;
        if (await termsWaitedFor(msg("\"{button}\" stays greyed out", { button: create.text }))) continue;
        await handOff(msg("\"{button}\" is still greyed out, so the site wants something else on this page.{@missing} Fill it in the panel, then click Continue in the sidebar.", { button: create.text, missing }));
        handedOff = scan.signature;
        continue;
      }
      if (!ctx.allowSubmit) return "final-step";
      if (createStayed >= CREATE_TRIES) {
        throw new Error(msg("The site kept showing its create page after {count} clicks on \"{button}\", so the account wasn't made", { count: CREATE_TRIES, button: create.text }));
      }
      // CleanTalk refuses a form sent too soon after its page loaded, and every form of a profile
      // whose address it listed as a spam sender (antiSpam.ts).
      if (await ctx.cdp.evaluate<boolean>(CLEANTALK_ON_PAGE).catch(() => false)) {
        const listed = ctx.cleantalkListed?.();
        if (listed) {
          await handOff(cleantalkSkip(listed));
          handedOff = scan.signature;
          continue;
        }
        const since = await ctx.cdp.evaluate<number>("performance.now()").catch(() => CLEANTALK_MIN_MS);
        if (since < CLEANTALK_MIN_MS) {
          ctx.log(msg("Page {page}: waiting {seconds} s, as CleanTalk refuses a form sent too soon after its page loaded", { page, seconds: Math.ceil((CLEANTALK_MIN_MS - since) / 1000) }));
          await ctx.cdp.sleep(CLEANTALK_MIN_MS - since);
        }
      }
      ctx.log(msg("Page {page}: everything is filled, clicking \"{button}\"", { page, button: create.text }));
      const sentAt = Date.now();
      const alertsBefore = await alertsNow(ctx);
      ctx.createClicked?.();
      await clickPastCover(ctx, sel(create.pqId));
      await waitForAnswer(ctx, scan, { at: sentAt, alerts: alertsBefore }, (text) => saysAccountExists(text, EXISTING_ACCOUNT_REPLY), form);
      // Sites often challenge the click itself (a CAPTCHA or a code), or refuse it with an error.
      await handOffIfBlocked(ctx, blockers);
      const after = await scanPage(ctx.cdp, form);
      // The page stayed: its create button still shows, at the same address, though its fields can
      // have changed with it (MOD Pizza's and Pei Wei's "Required" drawn into a label). No send.
      const stayed = after.buttons.some((b) => isSubmit(b, after)) && (after.signature === scan.signature || after.url === scan.url);
      if (stayed) createStayed++;
      // A bot manager can answer the click with its block page (Dillard's "Access Denied"): the
      // account isn't made.
      if (await ctx.cdp.evaluate<boolean>(`/^(access denied|403 forbidden|forbidden)\\b/i.test(document.title.trim())`)) {
        await handOff(msg("The site answered \"{button}\" with an Access Denied page, so the account wasn't created. Try again later in the panel, then click Continue in the sidebar.", { button: create.text }));
        handedOff = after.signature;
        continue;
      }
      // A password the site refuses only once it is sent: the page is filled again with the next
      // saved password, if one fits what the site says, and sent again. What it says can change
      // the page's signature, so only its create button showing still counts.
      if (after.buttons.some((b) => isSubmit(b, after))) {
        for (const field of after.fields.filter((f) => f.inputType === "password" && planFor(f, ctx, rules).question === "accountPassword")) {
          if (tryNextPassword(await siteMessage(ctx, field, redact))) continue passes;
        }
      }
      if (stayed) {
        // What the site's own requests got back: the reply to the form says why it stayed (an
        // invalid field, a failed CAPTCHA), or that nothing failed at all.
        const answer = await repliesSince(ctx, sentAt, redact);
        if (answer.line) ctx.log(msg("Page {page}: the site answered \"{button}\" with {@line}", { page, button: create.text, line: answer.line }));
        // A site can look the email up only once the form is sent (Best Buy's "An account with this
        // email already exists." over its form), and say so on the page, in a message beside the
        // form (Furniture Row's) or in its reply.
        let alert = await newAlerts(ctx, alertsBefore, redact);
        // A form sent back as a new page can draw its message a moment after it loads (Hyvä's, from
        // a cookie): up to 3 s for one, where nothing else says why it stayed.
        for (let tries = 0; !alert && !answer.said && after.signature !== scan.signature && tries < 12; tries++) {
          await ctx.cdp.sleep(250);
          alert = await newAlerts(ctx, alertsBefore, redact);
        }
        if ([after.text, alert, answer.said].some((text) => saysAccountExists(text, EXISTING_ACCOUNT_REPLY))) {
          ctx.log(msg("Page {page}: the site already has an account for this email, so there is nothing to create", { page }));
          return "existing-account";
        }
        // A form turned down as a bot's is a bot check, which the user can't fix in the form.
        if (answer.blocked) {
          await handOff(msg("The site turned \"{button}\" down as a bot check (it answered: \"{said}\"), so the account wasn't created. Try again later in the panel, then click Continue in the sidebar.", { button: create.text, said: answer.blocked }));
          handedOff = after.signature;
          continue;
        }
        // A site can make the account and keep its form showing (Furniture Row, Ocean State Job
        // Lot), or say so only in a message over it (Bulk Reef Supply's "Thank you for
        // registering"): its reply returns the new account, or its message says it was made.
        const madeSays = rules.madeText?.exec(after.text)?.[0];
        if (answer.made || SAYS_MADE.test(alert) || madeSays) {
          ctx.log(answer.made ? msg("Page {page}: the site made the account (its reply to \"{button}\", {reply}, returns it), though its form still shows", { page, button: create.text, reply: answer.made })
            : msg("Page {page}: the site made the account (it says: \"{said}\"), though its form still shows", { page, said: madeSays ?? alert }));
          return "submitted";
        }
        // A form the site drew anew with something the profile answers still empty (a box it shows
        // only now) is filled again, once, and sent again. Not one that now asks what only the user
        // can answer (Magento's CAPTCHA box, drawn after a failed try): that goes to the user, with
        // what the site says.
        const answers = (f: PageField) => planFor(f, ctx, rules, keepTicked.has(fieldKey(f, after.fields))).answer;
        if (after.signature !== scan.signature && refilledAt !== after.signature && after.fields.some((f) => {
          const answer = answers(f);
          return answer && (answer.kind === "text" || answer.kind === "choice" ? !isAnswered(f, after.fields) : answer.kind === "check" && !f.checked);
        }) && !after.fields.some((f) => f.required && !isAnswered(f, after.fields) && !answers(f))) {
          refilledAt = after.signature;
          ctx.log(msg("Page {page}: the site turned \"{button}\" down and drew its form anew, so it is filled again", { page, button: create.text }));
          continue;
        }
        // A terms box it waited for, saying so only now ("Please agree to all terms and conditions").
        if (AGREE_FIRST.test(`${alert} ${answer.said}`) && (await termsWaitedFor(msg("\"{button}\" was turned down", { button: create.text })))) continue;
        // A username the site refuses only once it is sent (taken): what the site says about it.
        // And what it drew into the form's labels ("Required"), box by box.
        const refusals: string[] = drawnInto(scan, after, redact);
        let suggested: string | null = null;
        for (const field of after.fields.filter((f) => planFor(f, ctx, rules).question === "username")) {
          const said = await siteMessage(ctx, field, redact);
          // One the site suggests in its place, once (edX's): taken, and the account sent again.
          suggested ||= said && !usernameSuggested ? await takeSuggestedUsername(ctx, field, redact) : null;
          if (said) refusals.push(` ${msg("For \"{field}\" it says: {said}", { field: redact(fieldName(field)), said: `${said}${/[.!?]$/.test(said) ? "" : "."}` })}`);
        }
        if (suggested) {
          usernameSuggested = true;
          ctx = withUsername(ctx, suggested);
          continue;
        }
        // The site's code hears it first: a platform's limit counted (kit/accountLimit.ts), which may end the run here.
        rules.createRefused?.([alert, answer.said].filter(Boolean).join(" "));
        const said = itSaid(alert, answer.said);
        await handOff(msg("The site hasn't created the account yet.{@said}{@refusals} Fix anything it highlighted and click \"{button}\" in the panel yourself, then click Continue in the sidebar.", { said, refusals: refusals.join(""), button: create.text }));
      }
      // The code step the click led to, still showing once its code was typed (and sent, by
      // enterEmailedCode or the user): the account isn't made until the site takes the code, unless
      // the page says it is made (madeText, SAYS_MADE). Musely's stayed on its step, the code typed.
      if (await codeStepStays(ctx, rules)) {
        await handOff(msg("The site still shows its code step, so the account isn't made until its code is sent. Send it with the site's button in the panel, then click Continue in the sidebar."));
        if (await codeStepStays(ctx, rules)) throw new Error(msg("The site still shows its code step, so the account wasn't made"));
      }
      return "submitted";
    }
    if (final) {
      // Questions the profile can't answer go to the user here even when the site doesn't mark
      // them required (Mission Lane marks nothing; Citi greys out submit until its credit report
      // authorization is ticked): the next click is the user's own submit.
      const toFill = [...unknown, ...pending.filter((name) => !unknown.includes(name))];
      // A CAPTCHA left for the submit (ctx.captchaAtSubmit) is named with the rest.
      const captcha = ctx.captchaAtSubmit ? await blockerShowing(ctx.cdp, blockers) : "";
      if (isCaptcha(captcha)) toFill.push(theBlocker(captcha));
      if (toFill.length) await handOff(needs(toFill));
      // A review-only rate check: the user is shown the lender's own soft-inquiry sentence beside it.
      if (reviewOnly) await tellRateCheckSaid(ctx);
      if (!ctx.prequalSubmit) return "final-step";
      // What the user filled is read again before anything is submitted (a YOLO run parks instead).
      if (toFill.length && handedOff !== scan.signature) {
        handedOff = scan.signature;
        continue;
      }
      const submit = scan.buttons.find((b) => isSubmit(b, scan))!;
      // The whole page, not only the form: the wording often sits beside it or above the button.
      const decision = submitDecision((await scanPage(ctx.cdp)).text, ctx.prequalSubmit.phrases);
      if (!decision.submit) {
        ctx.log(msg("Page {page}: not clicking \"{button}\", as {@why}", { page, button: submit.text, why: decision.why }));
        ctx.prequalSubmit.report({ sent: false, decision: { ...decision, wording: redact(decision.wording) } });
        return "review-before-submit";
      }
      if (submit.disabled && !(await waitForEnabled(ctx.cdp, submit.pqId))) {
        await handOff(msg("\"{button}\" is still greyed out, so the site wants something else on this page.{@missing} Fill it in the panel, then click Continue in the sidebar.", { button: submit.text, missing }));
        handedOff = scan.signature;
        continue;
      }
      ctx.log(msg("Page {page}: the page says \"{said}\", so clicking \"{button}\"", { page, said: redact(decision.wording), button: submit.text }));
      const outcome = await submitPrequal(ctx, rules, submit, scan.signature, redact, (b, at) => isNext(b, at) || isSubmit(b, at));
      ctx.prequalSubmit.report({ sent: true, wording: redact(decision.wording), outcome });
      return "submitted";
    }
    // An optional question we can't answer is skipped rather than answered with Next.
    const skip = recognised === 0 && rules.skip ? scan.buttons.find((b) => rules.skip!.test(b.text)) : undefined;
    const advance = skip ?? next;
    // A test run never sends a step that may be the final one, whatever its button reads: it
    // stops there before anything on it goes to the user (State Farm's consumer report consent).
    // A hard-pull application's steps were judged by the stricter application guard above.
    // A review-only rate check stops there in a real run too, once the step is filled: the app
    // never clicks a button that may send the check, and what is left to answer goes to the user.
    const stopAt = (ctx.testRun || reviewOnly) && advance && !hardPull ? await testRunStopsAt(ctx, rules, scan, advance) : "";
    if (stopAt && ctx.testRun) {
      ctx.log(msg("Page {page}: test mode: stopped at the final step, as {@why}, so \"{button}\" isn't clicked", { page, why: redact(stopAt), button: advance!.text }));
      return "final-step";
    }
    if (stopAt) {
      ctx.log(msg("Page {page}: this step may send the prequalification, as {@why}, so \"{button}\" isn't clicked: it is yours to review and submit", { page, why: redact(stopAt), button: advance!.text }));
      if (unknown.length) await handOff(needs(unknown));
      await tellRateCheckSaid(ctx);
      return "final-step";
    }
    if (unknown.length && (await handOffIfBlocked(ctx, blockers))) continue;
    if (unknown.length) {
      await handOff(needs(unknown));
      handedOff = scan.signature;
      continue; // rescan: the user may also have moved to the next page
    }
    if (!advance && recognised === 0 && handedOff !== scan.signature) {
      // No field, and no button to go on with: the page may still be loading (Gap's email
      // lookup, after its Continue, shows only "Back" and a spinner for a few seconds), so it
      // gets a while longer, once. So does a page with only fields we don't know (a header's
      // search box) that is still loading: it was used before its load event (Cdp.goto), and
      // may draw its form yet.
      if ((!scan.fields.length || ctx.cdp.loading()) && waitedOnEmpty !== page) {
        waitedOnEmpty = page;
        ctx.log(msg("Page {page}: nothing to fill yet, waiting for it to load", { page }));
        await waitForSettledPage(ctx.cdp, scan.signature, 10_000, form);
        continue;
      }
      if (scan.covered) {
        await handOff("A pop-up is covering the form. Close it in the panel, then click Continue in the sidebar.");
        handedOff = scan.signature;
        continue;
      }
      // No way forward and nothing we know here: not a form step to act on.
      ctx.log(msg("Page {page}: nothing recognised, stopping here", { page }));
      return "unrecognized-page";
    }
    if (!advance) {
      // A pop-up that opened as the page was filled hides the form's button (Star Furniture's
      // "Register to win", seconds after a page used before its load event): closed, and the
      // page read again.
      if (await closeCover(ctx, form, [rules.next, rules.submit])) continue;
      // A dialog of the site's own, outside the form, can say the account exists and cover the
      // form's button (Michaels' "We found an existing account", opened as its phone is typed).
      if (rules.signUp && saysAccountExists((await scanPage(ctx.cdp)).text, EXISTING_ACCOUNT_REPLY)) {
        ctx.log(msg("Page {page}: the site already has an account for these details, so there is nothing to create", { page }));
        return "existing-account";
      }
      if (rules.signUp && tickAgain("the page shows no button to go on")) continue;
      await handOff(rules.signUp
        ? "I can't find the button that continues or creates the account on this page. Move on yourself, then click Continue in the sidebar."
        : "I can't find a Next button on this page. Move to the next page yourself, then click Continue in the sidebar.");
      handedOff = scan.signature;
      continue;
    }
    // Nor is a sign-up's step whose boxes sit in a form read as a sign-in form one to go on from.
    const empty = rules.signUp && advance === next && handedOff !== scan.signature ? nothingFilled(scan, advance, filled, filledInRun, false, redact) : "";
    if (empty) {
      await handOff(msg("Nothing on this page was filled: {@why}. Fill it in the panel, then click Continue in the sidebar.", { why: empty }));
      handedOff = scan.signature;
      continue;
    }
    if (advance.disabled && !(await waitForEnabled(ctx.cdp, advance.pqId))) {
      if (rules.signUp && tickAgain(msg("\"{button}\" stays greyed out", { button: advance.text }))) continue;
      if (await termsWaitedFor(msg("\"{button}\" stays greyed out", { button: advance.text }))) continue;
      await handOff(msg("\"{button}\" is still greyed out, so the site wants something else on this page.{@missing} Fill it in the panel, then click Continue in the sidebar.", { button: advance.text, missing }));
      handedOff = scan.signature;
      continue;
    }
    const sentAt = Date.now();
    const alertsBefore = await alertsNow(ctx);
    await clickPastCover(ctx, sel(advance.pqId));
    movedOn = true;
    if (await waitForAnswer(ctx, scan, { at: sentAt, alerts: alertsBefore }, (text) => !!rules.signUp && saysAccountExists(text, EXISTING_ACCOUNT_REPLY), form)) {
      await waitForPreviousStepGone(ctx.cdp, scan, undefined, form);
      page++;
    } else {
      const answer = await repliesSince(ctx, sentAt, redact);
      if (answer.line) ctx.log(msg("Page {page}: the site answered \"{button}\" with {@line}", { page, button: advance.text, line: answer.line }));
      // A sign-up form can answer its own Next with "Looks like you already have an account!"
      // and stay put (Urban Outfitters'): the form's buttons still show, so only now does it count.
      if (rules.signUp && (saysAccountExists((await scanPage(ctx.cdp)).text, EXISTING_ACCOUNT_REPLY) || saysAccountExists(answer.said, EXISTING_ACCOUNT_REPLY))) {
        ctx.log(msg("Page {page}: the site already has an account for this email, so there is nothing to create", { page }));
        return "existing-account";
      }
      if (answer.blocked) {
        await handOff(msg("The site turned \"{button}\" down as a bot check (it answered: \"{said}\"). Try again later in the panel, then click Continue in the sidebar.", { button: advance.text, said: answer.blocked }));
        handedOff = scan.signature;
        continue;
      }
      const alert = await newAlerts(ctx, alertsBefore, redact);
      const said = itSaid(alert, answer.said) + (await flaggedSays(ctx, redact));
      await handOff(msg("The site didn't move on.{@said}{@missing} Fix anything it highlighted, then click Continue in the sidebar.", { said, missing }));
      handedOff = scan.signature;
    }
  }
  throw new Error(msg("Form had more pages than expected; stopping"));
}

/** Tells a review-only rate check's run the lender's own soft-inquiry sentence on the step it stopped on (AdapterContext.rateCheckSaid). */
async function tellRateCheckSaid(ctx: AdapterContext): Promise<void> {
  if (!ctx.rateCheckSaid) return;
  ctx.rateCheckSaid.report(softPullSaid((await scanPage(ctx.cdp)).text, ctx.rateCheckSaid.phrases));
}

/**
 * Why a test run (AdapterContext.testRun) must not click `button` on the step `scan`, as it may
 * be the final one whatever it says: a step that asks the SSN (on screen), a sign-up's step with a
 * terms or consent box on screen, and a prequalification's or quote's step that testStopReason
 * stops at (credit, consumer-report or insurance-score wording or a box agreeing to one, on screen
 * or behind a link, button, fold or tooltip on it; a button that names the check or shows the
 * quote). Empty when it may be clicked.
 */
async function testRunStopsAt(ctx: AdapterContext, rules: StepRules, scan: PageScan, button: PageScan["buttons"][number]): Promise<string> {
  const onScreen = async (f: PageField) => ctx.cdp.evaluate<boolean>(`(el => { if (!el) return false; const r = el.getBoundingClientRect(); return r.right > 0 && r.left < innerWidth; })(${query(sel(f.pqId))})`);
  for (const f of scan.fields) {
    if (planFor(f, ctx, rules).question === "ssn" && (await onScreen(f))) return "it asks your Social Security number";
  }
  if (rules.signUp) {
    for (const f of scan.fields) {
      if (f.control === "checkbox" && TERMS_BOX.test(f.haystack) && !NOT_TERMS.test(f.haystack) && (await onScreen(f))) return msg("it holds the terms box \"{field}\"", { field: fieldName(f) });
    }
    if (!rules.quote) return "";
  }
  const boxes: Array<{ name: string; haystack: string }> = [];
  for (const f of scan.fields) if (f.control === "checkbox" && (await onScreen(f))) boxes.push({ name: fieldName(f), haystack: f.haystack });
  const step = !rules.quote ? "prequal" : rules.quote.ownNext ? "quote-own-next" : "quote";
  return testStopReason(step, await ctx.cdp.evaluate<StepWording>(STEP_WORDING), button.text, boxes, rules.standingNotice);
}

/**
 * Why a hard-pull application's step `scan` may send the application (applicationStopReason), read
 * before anything on it is clicked, or "" where its button may be: its last step, a button to go on
 * with that reads as sending or agreeing, a box agreeing to it or its credit check, the SSN on
 * screen, or credit, hard-inquiry, e-signature or "By clicking ..." wording on screen or behind
 * something on it. `isNext` and `isSubmit` are the run's own readings of its buttons.
 */
async function applicationStepAt(
  ctx: AdapterContext, rules: StepRules, scan: PageScan,
  isNext: (b: PageScan["buttons"][number], page: PageScan) => boolean, isSubmit: (b: PageScan["buttons"][number], page: PageScan) => boolean,
): Promise<string> {
  const onScreen = async (f: PageField) => ctx.cdp.evaluate<boolean>(`(el => { if (!el) return false; const r = el.getBoundingClientRect(); return r.right > 0 && r.left < innerWidth; })(${query(sel(f.pqId))})`);
  const next = scan.buttons.find((b) => isNext(b, scan));
  const final = !next ? scan.buttons.find((b) => isSubmit(b, scan)) : undefined;
  // Every button the run could click to go on: the skip, the next, an account step's.
  const advance = [
    rules.skip ? scan.buttons.find((b) => rules.skip!.test(b.text)) : undefined,
    next,
    rules.account ? scan.buttons.find((b) => rules.account!.test(b.text)) : undefined,
  ].filter((b) => !!b).map((b) => b!.text);
  const boxes: Array<{ name: string; haystack: string }> = [];
  let ssn = false;
  let shown = 0;
  for (const f of scan.fields) {
    if (!(await onScreen(f))) continue;
    shown++;
    if (f.control === "checkbox") boxes.push({ name: fieldName(f), haystack: f.haystack });
    else if (["ssn", "ssnLast4"].includes(plan(f, ctx.profile, rules.questions).question ?? "")) ssn = true;
  }
  // A page with no box on screen and no button to go on (a product page, a results page) is no step of the form.
  if (!shown && !advance.length && !final) return "";
  const wording = await ctx.cdp.evaluate<StepWording>(STEP_WORDING);
  for (const button of advance.length ? advance : [""]) {
    const why = applicationStopReason({ advance: button, final: final?.text ?? "", boxes, ssn }, wording);
    if (why) return why;
  }
  return "";
}

/**
 * Sign-ups only, once the create button is clicked: whether the page still shows an emailed-code
 * step (codeStepShowing), its box empty or holding a code, with nothing on it saying the account is
 * made (StepRules.madeText, SAYS_MADE).
 */
async function codeStepStays(ctx: AdapterContext, rules: StepRules): Promise<boolean> {
  if (!(await codeStepShowing(ctx.cdp, rules.blockers))) return false;
  const text = (await scanPage(ctx.cdp)).text;
  return !SAYS_MADE.test(text) && !rules.madeText?.test(text);
}

/**
 * Clicks a prequalification's final button (`submit`, on the page `signature`) and reads how it
 * came out from the page the site shows next (prequalResult), waiting up to 30 s past a "checking"
 * page for one that says. `formButton` tells a page's Next or submit button. A site that stays on
 * the form, or asks for a code or a bot check, goes to the user, then the page they leave is read.
 */
async function submitPrequal(
  ctx: AdapterContext, rules: StepRules, submit: PageScan["buttons"][number], signature: string, redact: (s: string) => string,
  formButton: (b: PageScan["buttons"][number], page: PageScan) => boolean,
): Promise<PrequalOutcome> {
  const sentAt = Date.now();
  const alertsBefore = await alertsNow(ctx);
  await clickPastCover(ctx, sel(submit.pqId));
  const moved = await waitForSettledPage(ctx.cdp, signature, undefined, rules.form);
  await handOffIfBlocked(ctx, rules.blockers);
  if (!moved && (await scanPage(ctx.cdp, rules.form)).buttons.some((b) => rules.submit.test(b.text))) {
    const answer = await repliesSince(ctx, sentAt, redact);
    if (answer.line) ctx.log(msg("The site answered \"{button}\" with {@line}", { button: submit.text, line: answer.line }));
    const alert = await newAlerts(ctx, alertsBefore, redact);
    const said = itSaid(alert, answer.said) + (await flaggedSays(ctx, redact));
    await ctx.handOff(msg("The site didn't move on from \"{button}\".{@said} Fix anything it highlighted and click \"{button}\" in the panel yourself, then click Continue in the sidebar.", { button: submit.text, said }));
  }
  const deadline = Date.now() + 30_000;
  for (;;) {
    const page = await scanPage(ctx.cdp);
    const formStep = page.buttons.some((b) => formButton(b, page));
    const outcome = prequalResult(page.text, formStep);
    if (outcome.result !== "no-decision" || formStep || Date.now() > deadline) {
      // What the page says about the offer, for the Offers board: read from its text with the profile's values taken out.
      const terms = offerTerms(redact(page.text), outcome.result);
      return { ...outcome, said: redact(outcome.said), ...(terms ? { terms } : {}) };
    }
    await ctx.cdp.sleep(1000);
  }
}
