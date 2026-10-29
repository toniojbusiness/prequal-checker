import type { Need, SiteOutcomeKind, SiteProblem, YoloState } from "../shared/types";
import type { BackendEnvironment } from "./api/config";
import { scrub, type ScrubContext } from "./report";

/**
 * How a site's run ended, as a customer's app tells the backend after each site (POST
 * /site-outcomes, api/siteOutcomeService.ts), for the owner's Site problems panel: its kind, and for
 * one that made no account a category and the reason in a line. The reason leaves the computer
 * only as reasonOf makes it: the run's message, redacted for its profile already (main.ts'
 * redactReason), then with every value saved on the computer, email address, code or long number,
 * token, key and link's details taken out (report.ts' scrub), and then whatever a page said or a
 * value typed (text in double quotes, or after "says:"), every link but its host, and anything past
 * REASON_LENGTH. Nothing says which account, profile or run it was.
 */

/**
 * The environments whose customer builds tell their runs' outcomes: not prod yet, whose privacy
 * policy (legal/privacy-policy.md, 2026-11) says a customer's results stay on their computer.
 * Prod joins with the policy that says it sends them, which its customers accept first.
 */
export const OUTCOME_ENVIRONMENTS: readonly BackendEnvironment[] = ["dev", "staging"];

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
 * skipped too; done is made (an account there already, account-exists); failed and Needs you say
 * why in a word.
 */
export function outcomeOf(end: RunEnd): Outcome | null {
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
 * `reason` as it is sent (see the module's comment): scrubbed as a problem report's logs are, then
 * what a page said or a value typed, links' paths and queries and runs of spaces taken out, and cut
 * to REASON_LENGTH. "" for nothing left.
 */
export function reasonOf(reason: string, context: ScrubContext): string {
  const line = scrub(reason, context)
    .replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ")
    // A link's scheme and host alone: its path and query may be someone's too (scrub keeps a page's), to the next space or quote, a value redacted in it too.
    .replace(/\b([a-z][a-z0-9+.-]*):\/\/([^\s/?#"'<>:[\]]+)[^\s"']*/gi, (_, scheme: string, host: string) => `${scheme.toLowerCase()}://${host.toLowerCase()}`)
    // What a page said: in double quotes, or after its "says:" to the next bracket's end or the line's.
    .replace(/"[^"]*"|“[^”]*”/g, (quote) => `${quote[0]}…${quote[quote.length - 1]}`)
    .replace(/\b(says|said|answered|reads)\s*:\s*[^)]*/gi, "$1: …")
    .replace(/\s+/g, " ")
    .trim();
  return line.length > REASON_LENGTH ? `${line.slice(0, REASON_LENGTH - 1)}…` : line;
}
