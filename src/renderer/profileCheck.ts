import { t, tn } from "../shared/i18n";
import type { CheckedField, ProfileCheck, ProfileCheckAsk, ProfileCheckItem } from "../shared/profileCheck";
import type { Api, YoloScope } from "../shared/types";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/** The run a YOLO confirmation would start: what it takes, and the profiles it runs. */
export interface PlannedRun {
  scope: YoloScope;
  includeDone: boolean;
  hardPull: boolean;
  profiles: readonly string[];
}

export interface ProfileCheckUi {
  /** The YOLO confirmation shows `run`, or (null) has closed: its profiles' checks follow. */
  planned(run: PlannedRun | null): void;
  /** The profile in use, its details or its outcomes changed: every check shown is asked again. */
  refresh(): void;
}

interface Options {
  /** Under the YOLO confirmation's message, and under the profile card's summary. */
  confirm: HTMLElement;
  card: HTMLElement;
  /** The profile editor's form: a detail is fixed in its box there. */
  form: HTMLFormElement;
  /** A detail's name, as the editor labels its box. */
  label(field: CheckedField): string | undefined;
  /** The profile in use's id. */
  active(): string;
  /** A profile's name, as the profile menu has it. */
  name(profile: string): string;
  /** Opens the profile editor for the profile in use. */
  edit(): void;
  /** Puts another profile in use, as the profile menu does; false where it can't be now. */
  use(profile: string): Promise<boolean>;
}

/**
 * The Profile check (docs/profile-check.md), where it shows: under the YOLO confirmation's
 * message, one line for each of the run's profiles with something missing ("3 details are missing.
 * 41 sites would stop and wait for you."), which opens the list of them; and the same under the
 * profile card's summary, for every site the profile in use has left. Each detail has a button
 * that opens the profile editor at its box, or at its question under Site questions. Nothing shows
 * where nothing is missing, and nothing here stops a run: Start stays as it is. It is told which
 * details and how many sites, never a value.
 */
export function initProfileCheck(api: Api, h: H, opts: Options): ProfileCheckUi {
  /** The checks the confirmation shows, by profile, in the run's order; none while it is closed. */
  let run: PlannedRun | null = null;
  /** Counts each ask, so an answer that comes after a newer ask is dropped. */
  let asked = { confirm: 0, card: 0 };
  /** The lists left open, by where and whose, kept as the checks are asked again. */
  const open = new Set<string>();
  let timer: number | undefined;

  const check = (ask: ProfileCheckAsk): Promise<ProfileCheck | null> => api.checkProfile(ask).catch(() => null);

  /** Opens the editor at a detail's box or question, for the profile whose check it is. */
  async function fix(profile: string, item: ProfileCheckItem): Promise<void> {
    if (profile !== opts.active() && !(await opts.use(profile))) return;
    if (opts.form.hidden) opts.edit();
    const target = item.target;
    const box = target.kind === "field"
      ? opts.form.querySelector<HTMLElement>(`[name="${target.field}"]`)
      : [...opts.form.querySelectorAll<HTMLElement>(".site-question-site")]
          .filter((site) => site.querySelector("h4")?.textContent === target.siteName)
          .flatMap((site) => [...site.querySelectorAll<HTMLElement>(".site-question")])
          .find((row) => row.querySelector(".field > span")?.textContent === target.question)
          ?.querySelector<HTMLElement>("select, input") ?? opts.form.querySelector<HTMLElement>("#site-questions");
    if (!box) return;
    const row = box.closest<HTMLElement>(".field, .site-question") ?? box;
    row.scrollIntoView({ block: "center" });
    box.focus({ preventScroll: true });
    row.classList.add("profile-check-target");
    window.setTimeout(() => row.classList.remove("profile-check-target"), 2500);
  }

  /** A detail's line: its name, what is wrong and how many sites need it, and its button. */
  function line(profile: string, item: ProfileCheckItem): HTMLElement {
    const target = item.target;
    // A box's name without what its label says in brackets after it: "Username (optional)" is "Username".
    const name = target.kind === "field" ? (opts.label(target.field) ?? target.field).replace(/ ?[(（][^()（）]*[)）]\??$/, "") : target.question;
    const wrong = target.kind === "question" ? t("Not answered") : item.problem === "empty" ? t("Not filled in") : t("Sites won't take this value");
    const note = target.kind === "question" ? `${target.siteName} · ${wrong}` : `${wrong} · ${tn(item.sites, "{n} site", "{n} sites")}`;
    const button = h("button", { className: "link", type: "button", textContent: t("Fix") });
    button.setAttribute("aria-label", t("{action}: {detail}", { action: t("Fix"), detail: name }));
    button.addEventListener("click", () => void fix(profile, item));
    return h("li", { className: "profile-check-item" },
      h("span", { className: "profile-check-what" }, h("span", { className: "profile-check-name", textContent: name }), h("span", { className: "profile-check-note", textContent: note })),
      button);
  }

  /** A profile's check, folded: its one line, and under it the details. Nothing where nothing is missing. */
  function block(where: "confirm" | "card", profile: string, found: ProfileCheck | null): HTMLElement[] {
    if (!found?.items.length) return [];
    const key = `${where} ${profile}`;
    const n = found.items.length;
    const said = [
      found.items.every((item) => item.problem === "empty") ? tn(n, "{n} detail is missing.", "{n} details are missing.") : tn(n, "{n} detail needs fixing.", "{n} details need fixing."),
      tn(found.sites, "{n} site would stop and wait for you.", "{n} sites would stop and wait for you."),
    ].join(" ");
    // Whose it is, where the run takes several profiles or one that isn't in use.
    const whose = where === "confirm" && (run!.profiles.length > 1 || profile !== opts.active()) ? [h("strong", { className: "profile-check-who", textContent: opts.name(profile) })] : [];
    const details = h("details", { className: "profile-check", open: open.has(key) },
      h("summary", {}, ...whose, h("span", { className: "profile-check-said", textContent: said })),
      h("ul", { className: "profile-check-list" }, ...found.items.map((item) => line(profile, item))));
    details.addEventListener("toggle", () => {
      if (details.open) open.add(key);
      else open.delete(key);
    });
    return [details];
  }

  function show(host: HTMLElement, blocks: HTMLElement[]): void {
    // The list a keyboard is in stays where it is: only what changed is drawn again.
    const focused = host.contains(document.activeElement) ? [...host.querySelectorAll("button, summary")].indexOf(document.activeElement as Element) : -1;
    host.replaceChildren(...blocks);
    host.hidden = !blocks.length;
    if (focused >= 0) host.querySelectorAll<HTMLElement>("button, summary")[focused]?.focus({ preventScroll: true });
  }

  async function askConfirm(): Promise<void> {
    const mine = ++asked.confirm;
    const planned = run;
    if (!planned) return show(opts.confirm, []);
    const found = await Promise.all(planned.profiles.map((profile) =>
      check({ scope: planned.scope, includeDone: planned.includeDone, hardPull: planned.hardPull, profile: profile === opts.active() ? null : profile })));
    if (mine !== asked.confirm || run !== planned) return;
    show(opts.confirm, planned.profiles.flatMap((profile, i) => block("confirm", profile, found[i] ?? null)));
  }

  async function askCard(): Promise<void> {
    const mine = ++asked.card;
    const profile = opts.active();
    const found = profile ? await check({ scope: null, includeDone: false, hardPull: true, profile: null }) : null;
    if (mine !== asked.card || profile !== opts.active()) return;
    show(opts.card, block("card", profile, found));
  }

  const same = (a: PlannedRun | null, b: PlannedRun | null) =>
    !!a && !!b && a.scope === b.scope && a.includeDone === b.includeDone && a.hardPull === b.hardPull && a.profiles.length === b.profiles.length && a.profiles.every((p, i) => p === b.profiles[i]);

  const refresh = () => {
    window.clearTimeout(timer);
    // Outcomes come one after another while sites run: asked once they pause.
    timer = window.setTimeout(() => {
      void askCard();
      void askConfirm();
    }, 300);
  };
  // A run's outcome, or a question it added or had turned down, changes what is left to fix.
  api.onLedger(refresh);
  api.onProfile(refresh);
  api.onSites(refresh);

  return {
    planned(next) {
      if (same(run, next)) return;
      // A confirmation opened anew starts folded.
      if (!run || !next) for (const key of [...open]) if (key.startsWith("confirm ")) open.delete(key);
      run = next;
      void askConfirm();
    },
    refresh,
  };
}
