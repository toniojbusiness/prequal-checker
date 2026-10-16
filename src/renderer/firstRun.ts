import { inSection, type RunState, type SiteInfo } from "../shared/types";

/**
 * The first-run guide's state and its steps, kept apart from the overview that shows it
 * (renderer.ts) so they can be tested: add a profile, connect Gmail for codes, and try one site
 * as a test run. Kept in the sidebar's local storage, for this computer: whether the guide was
 * hidden, whether Gmail was ever connected (Google ends a testing-mode connection after 7 days,
 * which doesn't undo the step), and how the last test run went. Nothing of a profile is kept.
 */

export type FirstRunStep = "profile" | "gmail" | "test";

export const FIRST_RUN_STEPS: readonly FirstRunStep[] = ["profile", "gmail", "test"];

export interface TestedSite {
  site: string;
  name: string;
  /** The run's last status: how it ended, in its own words. */
  message: string;
  /** Whether it got through: filled up to its final button, or to a page it stopped on. */
  passed: boolean;
}

export interface FirstRunState {
  /** Hidden from the overview; the Account card brings it back. */
  dismissed: boolean;
  gmailConnected: boolean;
  tested: TestedSite | null;
}

export const FIRST_RUN_KEY = "oneprofile.firstRun";

const EMPTY: FirstRunState = { dismissed: false, gmailConnected: false, tested: null };

export function readFirstRun(storage: Pick<Storage, "getItem">): FirstRunState {
  try {
    const value = JSON.parse(storage.getItem(FIRST_RUN_KEY) ?? "null") as Partial<FirstRunState> | null;
    if (!value || typeof value !== "object") return { ...EMPTY };
    const tested = value.tested && typeof value.tested.site === "string" && typeof value.tested.name === "string" && typeof value.tested.message === "string"
      ? { site: value.tested.site, name: value.tested.name, message: value.tested.message, passed: value.tested.passed === true }
      : null;
    return { dismissed: value.dismissed === true, gmailConnected: value.gmailConnected === true, tested };
  } catch {
    return { ...EMPTY };
  }
}

export function writeFirstRun(storage: Pick<Storage, "setItem">, state: FirstRunState): void {
  try {
    storage.setItem(FIRST_RUN_KEY, JSON.stringify(state));
  } catch {
    // Storage unavailable: the guide shows again next time, which is harmless.
  }
}

/** Which steps are done: a profile with details saved, Gmail connected once, a test run that got through. */
export function stepsDone(state: FirstRunState, hasProfile: boolean): Record<FirstRunStep, boolean> {
  return { profile: hasProfile, gmail: state.gmailConnected, test: !!state.tested?.passed };
}

/** The step to do next, or null once all are done. */
export function currentStep(done: Record<FirstRunStep, boolean>): FirstRunStep | null {
  return FIRST_RUN_STEPS.find((step) => !done[step]) ?? null;
}

/** How a test run's end counts for the guide: got through, didn't (failed), or not an end at all (still going, or stopped by the user). */
export function testEnd(state: RunState): "passed" | "failed" | null {
  if (state === "ready-to-submit" || state === "results" || state === "submitted" || state === "stopped") return "passed";
  if (state === "failed") return "failed";
  return null;
}

/**
 * The sites the guide offers for its test run, best first: simple sign-ups (no SSN, no emailed
 * code) not run yet, then any sign-up not run, then the rest; alphabetical within each, `tried`
 * (sites a test run failed on) last.
 */
export function testCandidates(sites: SiteInfo[], notRun: (id: string) => boolean, tried: ReadonlySet<string> = new Set()): SiteInfo[] {
  const rank = (site: SiteInfo) =>
    (tried.has(site.id) ? 6 : 0) + (inSection(site, "simple") ? 0 : site.kind === "signup" ? 2 : 4) + (notRun(site.id) ? 0 : 1);
  return [...sites].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}
