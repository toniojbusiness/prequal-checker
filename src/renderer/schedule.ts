import { t, formatDate, formatList, formatTime, localize, tn } from "../shared/i18n";
import type { Api, ProfilesView, Schedule, ScheduledPass, ScheduledRun, ScheduleView, SiteSection } from "../shared/types";
import { tally } from "./text";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/** The note beside a Sites at once choice: its most is this computer's, `max`. */
export function parallelNote(max: number): string {
  return t("Up to {count} on this computer, from its memory and processor", { count: max });
}

/** The time a new schedule is set for: overnight. */
const DEFAULT_TIME = "02:00";

export interface ScheduleCard {
  /** A scheduled run is going on. */
  going(): boolean;
  render(): void;
}

/**
 * The Scheduled card: when the scheduled YOLO run next starts and how the last one went, Stop
 * while one goes on, and its form: the sections and profiles it runs, its time, once or every
 * day, how many sites at once, and (a packaged app's) whether OneProfile opens at login. The main
 * process starts it at its time while the app is open (src/main/schedule.ts).
 */
export function initSchedule(api: Api, h: H, card: HTMLElement, options: {
  cleanError(err: unknown): string;
  /** The account's profiles now. */
  profiles(): ProfilesView;
  /** The sections the sidebar has sites in, in its order, and the one it shows. */
  sections(): SiteSection[];
  section(): SiteSection;
  /** A section's name ("Sign-ups"). */
  title(section: SiteSection): string;
  timeOf(iso: string): string;
  log(message: string, failed?: boolean): void;
  /** The most sites a YOLO run takes at once on this computer: the YOLO confirmation's choices, 1 to it. */
  maxParallel(): number;
}): ScheduleCard {
  const $ = (id: string) => card.querySelector<HTMLElement>(`#${id}`)!;
  const form = $("schedule-form") as HTMLFormElement;
  let view: ScheduleView = { schedule: null, next: null, last: null, openAtLogin: false, loginItems: false };
  let lastEnded: string | undefined;

  const going = () => !!view.last && !view.last.endedAt && !view.last.interrupted;
  /** A time as the sidebar says it, never wrapped before its AM or PM. */
  const timeOf = (iso: string) => options.timeOf(iso);

  /** "today at 2:00 AM", "tomorrow at 2:00 AM", or "Oct 18 at 2:00 AM". */
  function whenOf(iso: string): string {
    const date = new Date(iso);
    const time = formatTime(date);
    const day = (offset: number) => {
      const d = new Date();
      d.setDate(d.getDate() + offset);
      return d.toDateString();
    };
    if (date.toDateString() === day(0)) return t("today at {time}", { time });
    if (date.toDateString() === day(1)) return t("tomorrow at {time}", { time });
    return t("{day} at {time}", { day: formatDate(date, { month: "short", day: "numeric" }), time });
  }

  /** "2:00 AM", from "02:00". */
  function clockOf(time: string): string {
    const [hours, minutes] = time.split(":").map(Number);
    return formatTime(new Date(2000, 0, 1, hours, minutes));
  }

  /** The profiles' names it runs, those still saved: all of them by name, or how many. */
  function profileNames(schedule: Schedule): string {
    const names = options.profiles().profiles.filter((p) => schedule.profiles.includes(p.id)).map((p) => p.name);
    return names.length > 2 ? tn(names.length, "{n} profile", "{n} profiles") : formatList(names);
  }

  /** What it runs: "Prequalification and Sign-ups for Sam, 2 at once", "Sign-ups for Sam and Alex at the same time, 8 at once". */
  function whatOf(schedule: Schedule): string {
    const sections = schedule.sections.map((s) => options.title(s));
    const listed = formatList(sections);
    const many = options.profiles().profiles.length > 1;
    const together = schedule.together && schedule.profiles.length > 1;
    const who = profileNames(schedule) || t("no saved profile");
    const what = !many ? listed : together ? t("{sections} for {profiles} at the same time", { sections: listed, profiles: who }) : t("{sections} for {profiles}", { sections: listed, profiles: who });
    return schedule.parallel > 1 ? t("{what}, {count} at once", { what, count: schedule.parallel }) : what;
  }

  /** A pass by its section, and profile where there are several. */
  function passName(pass: ScheduledPass): string {
    return `${options.title(pass.section)}${options.profiles().profiles.length > 1 ? ` · ${pass.name}` : ""}`;
  }

  /** A run's sites, added up over its passes. */
  function totals(run: ScheduledRun): string[] {
    const sum = (key: "done" | "needsYou" | "failed" | "skipped" | "retried") => run.passes.reduce((n, p) => n + (p[key] ?? 0), 0);
    const parts = [
      ...(sum("done") ? [tn(sum("done"), "{n} done", "{n} done")] : []),
      ...(sum("needsYou") ? [tn(sum("needsYou"), "{n} needs you", "{n} need you")] : []),
      ...(sum("failed") ? [tn(sum("failed"), "{n} failed", "{n} failed")] : []),
      ...(sum("skipped") ? [tn(sum("skipped"), "{n} skipped", "{n} skipped")] : []),
      ...(sum("retried") ? [tn(sum("retried"), "{n} retried", "{n} retried")] : []),
    ];
    return parts;
  }

  /** The passes that say something: why one didn't run, or ran no site. */
  function notes(run: ScheduledRun): HTMLElement | null {
    const said = run.passes.filter((p) => p.note);
    if (!said.length) return null;
    return h("ul", { className: "schedule-notes" }, ...said.map((p) => h("li", {}, h("strong", { textContent: `${passName(p)}: ` }), localize(p.note!))));
  }

  function render(): void {
    const { schedule, last } = view;
    const isGoing = going();
    const editing = !form.hidden;
    const pill = $("schedule-state");
    pill.hidden = !schedule && !isGoing;
    pill.className = `pill schedule-state ${isGoing ? "yolo-running" : "yolo-queued"}`;
    pill.textContent = isGoing ? t("Running") : schedule?.repeat === "daily" ? t("Every day") : t("Once");
    const stop = $("schedule-stop") as HTMLButtonElement;
    stop.hidden = !isGoing;
    stop.disabled = !!last?.stopping;
    stop.textContent = last?.stopping ? t("Stopping") : t("Stop");
    stop.title = t("Ends the scheduled run: its YOLO run after the sites running, and any wait to run failed sites again");
    const edit = $("schedule-edit") as HTMLButtonElement;
    edit.hidden = editing;
    edit.textContent = schedule ? t("Edit") : t("Schedule");
    edit.title = schedule ? t("Changes or removes the scheduled run") : t("Schedules a YOLO run for a time of day");

    const next = $("schedule-next");
    if (isGoing && last) {
      // Its passes running now: one, or a section's for several profiles at the same time.
      const running = last.passes.filter((p) => p.state === "running");
      const pass = running[0];
      const many = options.profiles().profiles.length > 1;
      const names = running.map((p) => p.name);
      const who = names.length > 1 ? formatList(names) : pass?.name ?? "";
      // Counted by section where its profiles run at the same time, by pass otherwise.
      const steps = running.length > 1 ? [...new Set(last.passes.map((p) => p.section))] : last.passes;
      const at = running.length > 1 ? (steps as SiteSection[]).indexOf(pass!.section) : last.passes.indexOf(pass!);
      next.textContent = last.retryAt
        ? t("Started {when}. Its failed sites run again at {retry}.", { when: timeOf(last.dueAt), retry: timeOf(last.retryAt) })
        : pass ? (many ? t("Started {when}: {section} for {profiles}, {at} of {total}.", { when: timeOf(last.dueAt), section: options.title(pass.section), profiles: who, at: at + 1, total: steps.length })
          : t("Started {when}: {section}, {at} of {total}.", { when: timeOf(last.dueAt), section: options.title(pass.section), at: at + 1, total: steps.length }))
        : t("Started {when}.", { when: timeOf(last.dueAt) });
    } else if (schedule) {
      next.textContent = view.next
        ? t("Next run {when}: {what}.", { when: whenOf(view.next), what: whatOf(schedule) })
        : t("Ran once at {time}: {what}. Edit it to run again.", { time: clockOf(schedule.time), what: whatOf(schedule) });
    } else {
      next.textContent = t("No YOLO run is scheduled. Schedule one for when you're away, overnight say, and OneProfile starts it then if it's open.");
    }

    const shown = $("schedule-last");
    // While one goes on, its tally so far; after, the last one's.
    shown.hidden = !last || editing || (isGoing && !totals(last).length);
    if (last) {
      const when = last.missed ? t("Missed {when}: OneProfile wasn't open then, or the computer was asleep.", { when: timeOf(last.dueAt) })
        : last.interrupted ? t("Last run {when}; the app closed before it ended", { when: timeOf(last.dueAt) })
        : isGoing ? t("So far") : t("Last run {when}", { when: timeOf(last.dueAt) });
      const parts = last.missed ? [] : totals(last);
      shown.replaceChildren(
        tally([when, ...(parts.length || isGoing || last.note || last.missed ? parts : [t("no site ran")])]),
        ...(last.note && !isGoing ? [`. ${localize(last.note)}`] : []),
      );
      const said = editing ? null : notes(last);
      if (said) shown.append(said);
    }
  }

  /** A pick of several (sections, profiles), as the editor's choice pills. */
  function picks(name: string, legend: string, items: Array<[string, string]>, chosen: readonly string[]): HTMLFieldSetElement {
    return h(
      "fieldset",
      { className: "field wide" },
      h("legend", { textContent: legend }),
      h("div", { className: "choices" }, ...items.map(([value, label]) => {
        const input = h("input", { type: "checkbox", name, value, checked: chosen.includes(value) });
        return h("label", { className: "choice-option" }, input, h("span", { textContent: label }));
      })),
    );
  }

  function openForm(): void {
    const schedule = view.schedule;
    const { profiles, active } = options.profiles();
    const sections = options.sections();
    const sectionPicks = picks("scheduleSection", t("Sections"), sections.map((s) => [s, options.title(s)]), schedule?.sections ?? [options.section()]);
    // One profile: it's the one; several: those it runs, the one in use to start with.
    const profilePicks = profiles.length > 1 ? picks("scheduleProfile", t("Profiles"), profiles.map((p) => [p.id, p.name]), schedule?.profiles ?? [active]) : null;
    const time = h("input", { type: "time", name: "scheduleTime", value: schedule?.time ?? DEFAULT_TIME, required: true });
    const repeat = h("select", { name: "scheduleRepeat" },
      h("option", { value: "daily", textContent: t("Every day") }),
      h("option", { value: "once", textContent: t("Once") }));
    repeat.value = schedule?.repeat ?? "daily";
    const parallel = h("select", { className: "theme", name: "scheduleParallel", title: t("How many sites each YOLO run takes at the same time: the first shows in the panel, the others run beside it, unseen.") },
      ...Array.from({ length: options.maxParallel() }, (_, i) => h("option", { value: String(i + 1), textContent: String(i + 1) })));
    parallel.value = String(schedule?.parallel ?? 1);
    // With several profiles picked: theirs at the same time, sharing Sites at once, or one after another.
    const together = profilePicks
      ? h("label", { className: "include-done wide" }, h("input", { type: "checkbox", name: "scheduleTogether", checked: !!schedule?.together }), h("span", { textContent: t("Run the profiles at the same time, sharing Sites at once") }))
      : null;
    const parallelNoteEl = h("span", { className: "parallel-note" });
    const togetherBox = together?.querySelector("input");
    /** Shows the pick that applies: the profiles at the same time with several picked, and what Sites at once is then. */
    const showTogether = () => {
      const several = !!profilePicks && profilePicks.querySelectorAll("input:checked").length > 1;
      if (together) together.hidden = !several;
      const shared = several && !!togetherBox?.checked;
      parallelNoteEl.textContent = shared ? t("{note}, split evenly between the profiles", { note: parallelNote(options.maxParallel()) }) : parallelNote(options.maxParallel());
      // Each profile takes at least one at once.
      const picked = profilePicks?.querySelectorAll("input:checked").length ?? 1;
      if (shared && Number(parallel.value) < picked) parallel.value = String(Math.min(picked, options.maxParallel()));
    };
    profilePicks?.addEventListener("change", showTogether);
    togetherBox?.addEventListener("change", () => {
      // At the same time, the computer's most to start with: 8 split as 4 and 4.
      if (togetherBox.checked && !schedule?.together) parallel.value = String(options.maxParallel());
      showTogether();
    });
    showTogether();
    const login = view.loginItems
      ? h("label", { className: "include-done wide" }, h("input", { type: "checkbox", name: "scheduleLogin", checked: view.openAtLogin }), h("span", { textContent: t("Open OneProfile at login") }))
      : null;
    const error = h("div", { className: "form-error", role: "alert", hidden: true });
    const remove = h("button", { className: "link danger", type: "button", textContent: t("Remove schedule"), hidden: !schedule });
    const cancel = h("button", { className: "secondary", type: "button", textContent: t("Cancel") });
    const save = h("button", { className: "primary", type: "submit", textContent: schedule ? t("Save changes") : t("Schedule") });
    form.replaceChildren(
      sectionPicks,
      ...(profilePicks ? [profilePicks] : []),
      h("label", { className: "field" }, h("span", { textContent: t("Time") }), time),
      h("label", { className: "field" }, h("span", { textContent: t("Repeat") }), repeat),
      ...(together ? [together] : []),
      h("label", { className: "parallel wide" }, h("span", { textContent: t("Sites at once") }), parallel, parallelNoteEl),
      h(
        "ul",
        { className: "confirm-list schedule-rules" },
        h("li", { textContent: t("Each section runs as a YOLO run you start would, of its sites not done yet, one profile after another, or with several profiles at the same time, all of theirs at once. Your plan's rules apply: on OneProfile Run, each profile's run is charged as it starts.") }),
        h("li", { textContent: t("Sites that failed are run once more, 15 minutes after. A bot check, or a site that needs you, stays as it is.") }),
        h("li", { textContent: t("OneProfile must be open at that time; it keeps the computer awake while it runs.") }),
      ),
      ...(login ? [login] : []),
      error,
      h("div", { className: "form-actions" }, remove, cancel, save),
    );
    form.hidden = false;
    render();
    form.scrollIntoView({ block: "nearest" });
    time.focus();

    const fail = (err: unknown) => {
      error.textContent = options.cleanError(err);
      error.hidden = false;
      error.scrollIntoView({ block: "nearest" });
    };
    const checked = (name: string) => [...form.querySelectorAll<HTMLInputElement>(`input[name=${name}]:checked`)].map((i) => i.value);
    cancel.addEventListener("click", closeForm);
    remove.addEventListener("click", () => {
      void api.removeSchedule().then((next) => {
        options.log(t("The scheduled run was removed."));
        closeForm();
        show(next);
      }, fail);
    });
    form.onsubmit = (event) => {
      event.preventDefault();
      error.hidden = true;
      const asked = {
        sections: checked("scheduleSection") as SiteSection[],
        profiles: profilePicks ? checked("scheduleProfile") : [active],
        time: time.value,
        repeat: repeat.value as Schedule["repeat"],
        parallel: Number(parallel.value),
        together: !!togetherBox?.checked && !together?.hidden,
      };
      void (async () => {
        try {
          let next = await api.saveSchedule(asked);
          const open = form.querySelector<HTMLInputElement>("input[name=scheduleLogin]");
          if (open && open.checked !== next.openAtLogin) next = await api.setOpenAtLogin(open.checked);
          options.log(next.next ? t("A YOLO run is scheduled {when}.", { when: whenOf(next.next) }) : t("The scheduled run was saved."));
          closeForm();
          show(next);
        } catch (err) {
          fail(err);
        }
      })();
    };
  }

  function closeForm(): void {
    form.hidden = true;
    form.replaceChildren();
    render();
  }

  function show(next: ScheduleView): void {
    view = next;
    const ended = next.last?.endedAt;
    if (ended && ended !== lastEnded && lastEnded !== undefined && next.last && !next.last.missed) {
      const parts = totals(next.last);
      const what = parts.length ? parts.join(", ") : t("no site ran");
      options.log(next.last.note ? t("Scheduled run ended: {what}. {note}", { what, note: localize(next.last.note) }) : t("Scheduled run done: {what}.", { what }), !!next.last.note);
    }
    lastEnded = ended ?? "";
    render();
  }

  $("schedule-edit").addEventListener("click", openForm);
  $("schedule-stop").addEventListener("click", () => api.stopScheduled());
  api.onSchedule(show);
  void api.getSchedule().then(show, (err) => options.log(options.cleanError(err), true));
  // "today" and "tomorrow" turn over at midnight.
  setInterval(render, 60_000);
  return { going, render };
}
