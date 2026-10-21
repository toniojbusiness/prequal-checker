import type { LastRunView, QuestionView, ResultView, RunningView } from "../../shared/phoneProtocol";
import { EVERYTHING, PREQUAL_RESULTS, type RunStatus, type Schedule, type SiteInfo, type SiteQuestionEntry, type SiteRecord, type SiteSection, type YoloRun, type YoloScope } from "../../shared/types";
import { leftText, rateText, yoloProgress } from "../../shared/yoloProgress";

/**
 * What the paired phone is told of the app (remote.ts's state), worked out from what main.ts holds:
 * the run going on, the profile's outcomes, its site questions, the scheduled run. Each holds no
 * profile value: a run's live step is redacted before it is told (main.ts), and a site's outcome
 * is as the site ledger keeps it, redacted already.
 */

/** Each section's title, as the sidebar's tabs say it. */
export const SECTION_TITLES: Record<SiteSection, string> = { prequal: "Prequalification", signup: "Sign-ups", simple: "Simple sign-ups", quote: "Quotes" };

/** A YOLO run's title: its section's, or Everything. */
export function scopeTitle(scope: YoloScope): string {
  return scope === EVERYTHING ? "Everything" : SECTION_TITLES[scope];
}

/**
 * A YOLO run going on, as the phone shows it: its progress (yoloProgress.ts), and what each site
 * running is doing, by its latest status (`statuses`, by site, with `redact` taking the profile's
 * values out of each). `scheduled` names its place in a scheduled run.
 */
export function yoloRunning(run: YoloRun, statuses: ReadonlyMap<string, RunStatus>, redact: (message: string) => string, now: number, profile?: string, scheduled?: string): RunningView {
  const p = yoloProgress(run, now);
  const title = run.attended ? `Needs you pass · ${scopeTitle(run.kind)}` : run.kind === EVERYTHING ? "YOLO · Everything" : `YOLO · ${scopeTitle(run.kind)}`;
  return {
    kind: run.attended ? "pass" : "yolo",
    title: `${title}${run.test ? " · test" : ""}`,
    ...(profile ? { profile } : {}),
    ...(scheduled ? { scheduled } : {}),
    startedAt: run.resumedAt ?? run.startedAt,
    total: p.total,
    ended: p.ended,
    done: run.sites.filter((s) => s.state === "done").length,
    needs: p.needs,
    failed: p.failed,
    ...(p.perMinute ? { pace: rateText(p.perMinute) } : {}),
    ...(p.leftMs !== null ? { left: leftText(p.leftMs) } : {}),
    ...(p.section ? { section: `${SECTION_TITLES[p.section.section]}, ${p.section.at} of ${p.section.of}` } : {}),
    now: p.running.map((entry) => {
      const status = statuses.get(entry.id);
      return { site: entry.name, step: status ? redact(status.message) : "Starting", needsYou: status?.state === "needs-user" };
    }),
    stopping: run.stopping,
    ...(run.waiting ? { waiting: { until: run.waiting.until, reason: run.waiting.reason } } : {}),
  };
}

/** A site run alone, as the phone shows it. */
export function siteRunning(name: string, status: RunStatus | null, redact: (message: string) => string): RunningView {
  return { kind: "site", title: name, total: 1, ended: 0, done: 0, needs: status?.state === "needs-user" ? 1 : 0, failed: 0, now: [{ site: name, step: status ? redact(status.message) : "Starting", needsYou: status?.state === "needs-user" }], stopping: false };
}

/** The most outcomes the phone is told: the newest. */
export const RESULTS_TOLD = 30;

/**
 * The profile's outcomes the phone lists, newest first: each account a run made or found, each
 * prequalification's result, each quote asked for. Not what needs the user, or failed: the
 * sidebar lists those.
 */
export function resultsOf(records: Readonly<Record<string, SiteRecord>>, sites: ReadonlyArray<Pick<SiteInfo, "id" | "name" | "kind">>): ResultView[] {
  const results: ResultView[] = [];
  for (const site of sites) {
    const record = records[site.id];
    if (!record) continue;
    const base = { site: site.name, kind: site.kind, at: record.at };
    if (record.prequal) {
      const { result, said } = record.prequal;
      results.push({ ...base, outcome: PREQUAL_RESULTS[result], ...(said ? { said } : {}), tone: result === "declined" ? "bad" : result === "no-decision" ? "neutral" : "good" });
    } else if (record.account === "created") results.push({ ...base, outcome: "Account created", tone: "good" });
    else if (record.account === "existing") results.push({ ...base, outcome: "Account already exists", tone: "neutral" });
    else if (site.kind === "quote" && record.done) results.push({ ...base, outcome: "Quote asked for", tone: "neutral" });
  }
  return results.sort((a, b) => b.at.localeCompare(a.at)).slice(0, RESULTS_TOLD);
}

/** The most site questions the phone is told at once. */
export const QUESTIONS_TOLD = 20;

/** The profile's site questions left to answer, of the sites in the app, which the phone can answer for their next run. Never an answer saved. */
export function questionsOf(entries: readonly SiteQuestionEntry[], sites: ReadonlyArray<Pick<SiteInfo, "id">>): QuestionView[] {
  const listed = new Set(sites.map((s) => s.id));
  return entries
    .filter((q) => !q.answer && listed.has(q.site) && (q.control === "text" || q.options.length > 0))
    .slice(0, QUESTIONS_TOLD)
    .map(({ site, siteName, question, control, options }) => ({ site, siteName, question, control, options }));
}

/** What a scheduled run runs: "Prequalification and Sign-ups for Sam, 2 at once". */
export function scheduleWhat(schedule: Schedule, profiles: ReadonlyArray<{ id: string; name: string }>): string {
  const sections = schedule.sections.map((s) => SECTION_TITLES[s]);
  const listed = sections.length > 1 ? `${sections.slice(0, -1).join(", ")} and ${sections.at(-1)}` : (sections[0] ?? "");
  const names = profiles.filter((p) => schedule.profiles.includes(p.id)).map((p) => p.name);
  const together = schedule.together && names.length > 1 ? " at the same time" : "";
  const who = profiles.length > 1 ? ` for ${names.length > 2 ? `${names.length} profiles` : names.join(" and ") || "no saved profile"}${together}` : "";
  return `${listed}${who}${schedule.parallel > 1 ? `, ${schedule.parallel} at once` : ""}`;
}

/** A YOLO run's end, for its notification: "Sign-ups: 42 done, 3 need you, 1 failed", and whether it was stopped. */
export function finishedSummary(run: YoloRun, profile?: string): { title: string; body: string } {
  const count = (state: string) => run.sites.filter((s) => s.state === state).length;
  const parts = [`${count("done")} done`, ...(count("needs-user") ? [`${count("needs-user")} ${count("needs-user") === 1 ? "needs" : "need"} you`] : []), ...(count("failed") ? [`${count("failed")} failed`] : [])];
  const left = count("queued") + count("stopped");
  const stopped = left ? ` Stopped with ${left} not run.` : "";
  return { title: "YOLO run finished", body: `${scopeTitle(run.kind)}${profile ? ` for ${profile}` : ""}: ${parts.join(", ")} of ${run.sites.length}.${stopped}` };
}

/** Of `runs`, the one that ended last, leaving out test runs and passes over Needs you: or null. */
export function lastEnded(runs: ReadonlyArray<YoloRun | null | undefined>): YoloRun | null {
  let last: YoloRun | null = null;
  for (const run of runs) if (run?.endedAt && !run.test && !run.attended && (!last || run.endedAt > last.endedAt!)) last = run;
  return last;
}

/** The phone's view of the last YOLO run that ended: its summary, as its notification says it. */
export function lastRunOf(run: YoloRun | null, profile?: string): LastRunView | null {
  return run?.endedAt ? { summary: finishedSummary(run, profile).body, endedAt: run.endedAt } : null;
}
