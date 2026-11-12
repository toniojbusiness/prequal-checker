import type { Need, SiteOutcomeKind, SiteProblem, YoloState } from "../shared/types";
import { EMAIL_HAS_ACCOUNT, PERSON_HAS_ACCOUNT } from "./adapters/accountExists";
import { scrub, type ScrubContext } from "./report";

/**
 * How a site's run ended, as a customer's app tells the backend after each site (POST
 * /site-outcomes, api/siteOutcomeService.ts), for the owner's Site problems panel: its kind, and for
 * one that made no account a category and the reason in a line. The reason leaves the computer
 * only as reasonOf makes it: the run's message, redacted for its profile already (main.ts'
 * redactReason), then with every value saved on the computer, email address, code or long number,
 * token, key and link's details taken out (report.ts' scrub), and then whatever a page said or a
 * value typed (text in double quotes, or after "says:"), every link but its host, and anything past
 * REASON_LENGTH. Where what a site said (after "says:") is of a common kind (ANSWER_KINDS: "email
 * registered", "password rules"), the kind's fixed label is put beside the "…" in its place, so
 * the owner can tell why sites refused without any of their words. Nothing says which account,
 * profile or run it was.
 */

/** The longest reason sent: the backend's REASON_LENGTH. */
export const REASON_LENGTH = 200;

/** How a site's run left it, as runSiteNow settles it: its state, why, and what it met. */
export interface RunEnd {
  state: YoloState;
  reason: string;
  need?: Need;
  /** Done as the account was there already. */
  account?: "existing";
  /** The bot wall the run ended at: "showed a bot check", "blocked the connection (ERR_CONNECTION_RESET)", "showed an Access Denied page". */
  wall?: string;
  /** Stopped at the run's time limit. */
  timedOut?: boolean;
  /** A hard-pull application filled up to the step that sends it, for the user to submit (the app never does). */
  ready?: boolean;
}

/** An outcome to tell: its kind, and for one that made no account its category and the run's reason (redacted for its profile). */
export interface Outcome {
  kind: SiteOutcomeKind;
  category?: SiteProblem;
  reason?: string;
}

/** A page that wasn't as the site's file expects: what it looked for wasn't there, or did something else. */
const PAGE_CHANGED = /couldn't find|nothing to click|no option "|not found|didn't open|no longer shows|kept showing|more pages than expected|outside its allowed|couldn't type|off screen or covered|still shows its code step|didn't move on|hasn't created the account|still greyed out|nothing on this page was filled|wasn't recognized|didn't recognize/i;
/** The site couldn't be reached: Chromium's network errors. */
const NETWORK = /\bnet::ERR_|\bERR_[A-Z_]{4,}\b|ENOTFOUND|ECONNREFUSED|EAI_AGAIN/;
const TIMEOUT = /time limit|timed out|took too long/i;

/**
 * What `end` is to tell, or null for a run that didn't end on the site (stopped part way, waiting
 * in the queue): a bot wall it ended at is skipped (a bot check, the connection blocked, an Access
 * Denied page), as the YOLO run skips it; one left out as its anti-spam list has the address is
 * skipped too; done is made (an account there already, account-exists); a hard-pull application
 * filled for the user to submit is ready; failed and Needs you say why in a word.
 */
export function outcomeOf(end: RunEnd): Outcome | null {
  // The site worked: its application is filled for the user to submit, under Needs you or in front of them.
  if (end.ready && (end.state === "done" || end.state === "needs-user")) return { kind: "ready" };
  if (end.wall && (end.state === "failed" || end.state === "needs-user" || end.state === "skipped")) {
    const category: SiteProblem = /access denied/i.test(end.wall) ? "access-denied" : /^blocked/i.test(end.wall) ? "blocked" : "bot-check";
    return { kind: "skipped", category, reason: end.reason };
  }
  switch (end.state) {
    case "done":
      return { kind: end.account === "existing" ? "account-exists" : "made" };
    case "skipped":
      return { kind: "skipped", category: "spam-filter", reason: end.reason };
    case "needs-user":
      return { kind: "needs-you", category: end.need ?? "review", reason: end.reason };
    case "failed":
      return { kind: "failed", category: failureOf(end), reason: end.reason };
    default:
      return null;
  }
}

/** Why a run failed, in a word: its time limit or a wait that timed out, the site unreachable, a page not as its file expects, or anything else. */
function failureOf(end: RunEnd): SiteProblem {
  if (end.timedOut || TIMEOUT.test(end.reason)) return "timeout";
  if (NETWORK.test(end.reason)) return "network";
  if (PAGE_CHANGED.test(end.reason)) return "page-changed";
  return "error";
}

/**
 * The common kinds of thing a site says when it refuses a form, each by a fixed label that is all
 * a reason ever carries of them (reasonOf), tried in order. Never a site's own words.
 */
export const ANSWER_KINDS: ReadonlyArray<readonly [label: string, test: RegExp]> = [
  ["email registered", EMAIL_HAS_ACCOUNT],
  ["person registered", PERSON_HAS_ACCOUNT],
  ["bot check", /captcha|\brobot\b|\bhuman\b|\bbots?\b|\bsuspicious\b|\bspam\b/i],
  ["password rules", /\bpassword\b[^.!?]{0,80}\b(must|should|at least|characters?|requirements?|too (short|long|weak|common)|weak|strength|not (valid|allowed|strong))\b|\b(must|should) (contain|include|have)\b[^.!?]{0,40}\b(characters?|letters?|numbers?|digits?|symbols?|uppercase|lowercase)\b/i],
  ["invalid email", /\b(a )?valid e-?mail\b|\binvalid e-?mail\b|\be-?mail( address)? (is )?(not valid|invalid|incorrect)\b/i],
  ["phone", /\b(phone|mobile|cell)\b/i],
  ["username", /\buser ?name\b/i],
  ["birth date or age", /\b(date of birth|birth ?date|birthday|years old|your age|minimum age)\b/i],
  ["address", /\b(address|zip|postal code|postcode)\b[^.!?]{0,40}\b(invalid|not valid|not found|couldn't|could not|unable|verify|incorrect)\b/i],
  ["try again later", /\btoo many\b|\btry again later\b|\brate.?limit|\btemporarily (unavailable|blocked|disabled)\b/i],
  ["site error", /\bsomething went wrong\b|\bunexpected error\b|\binternal (server )?error\b|\ban error (has )?occurred\b|\bservice unavailable\b|\btry again\b/i],
  ["required field", /\brequired\b|\bcan(no|')t be (blank|empty)\b|\bplease (fill|enter|select|complete|provide|choose)\b|\bis missing\b|\bmandatory\b/i],
  ["terms", /\b(terms|agree|consent)\b/i],
];

/** The label of the first kind (ANSWER_KINDS) a site's words are of, beside their "…": " [password rules]", or "" for none. */
function answerKind(words: string): string {
  // An address scrub took out reads as the redactor gives it, as the account-exists wordings read it.
  const text = words.replace(/\[email\]/g, "<email>");
  const kind = ANSWER_KINDS.find(([, test]) => test.test(text));
  return kind ? ` [${kind[0]}]` : "";
}

/** A site's words after "says:": its quoted text where they start with a quote, else all of them. */
function saidWords(span: string): string {
  const quoted = /^\s*("[^"]*"?|“[^”]*”?)/.exec(span);
  return quoted ? quoted[1]! : span;
}

/**
 * `reason` as it is sent (see the module's comment): scrubbed as a problem report's logs are, then
 * what a page said or a value typed, links' paths and queries and runs of spaces taken out (the
 * kind in ANSWER_KINDS of what a site said labelled in its place), and cut to REASON_LENGTH. "" for nothing left.
 */
export function reasonOf(reason: string, context: ScrubContext): string {
  const line = scrub(reason, context)
    .replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ")
    // A link's scheme and host alone: its path and query may be someone's too (scrub keeps a page's), to the next space or quote, a value redacted in it too.
    .replace(/\b([a-z][a-z0-9+.-]*):\/\/([^\s/?#"'<>:[\]]+)[^\s"']*/gi, (_, scheme: string, host: string) => `${scheme.toLowerCase()}://${host.toLowerCase()}`)
    // What a page said: after its "says:" to the next bracket's end or the line's, or in double quotes.
    .replace(/\b(says|said|answered|reads)\s*:\s*([^)]*)/gi, (_, verb: string, span: string) => `${verb}: …${answerKind(saidWords(span))}`)
    .replace(/"[^"]*"|“[^”]*”/g, (quote) => `${quote[0]}…${quote[quote.length - 1]}`)
    .replace(/\s+/g, " ")
    .trim();
  return line.length > REASON_LENGTH ? `${line.slice(0, REASON_LENGTH - 1)}…` : line;
}
