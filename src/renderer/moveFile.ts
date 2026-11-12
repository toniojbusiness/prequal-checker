import { PASSPHRASE_MIN, passphraseProblem, passphraseStrength, STRENGTH_LABELS } from "../shared/passphrase";
import { t, tf, formatDate, formatList, tn, tr } from "../shared/i18n";
import { coversNote } from "../shared/plan";
import type { Api, MoveImportChoice, MoveImported, MoveImportPreview, MovePreviewProfile, ProfilesView } from "../shared/types";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

export interface MoveFile {
  /** Whether the export or the import is open in the card. */
  open(): boolean;
  openExport(): void;
  /** Picks the file in the system's dialog first: nothing opens in the card if that is cancelled. */
  openImport(): void;
  close(): void;
}

interface Options {
  cleanError(err: unknown): string;
  profiles(): ProfilesView;
  /** The import changed the profiles: the card and everything shown of them follow. */
  imported(result: MoveImported): Promise<void>;
  log(message: string, failed?: boolean): void;
  /** The card opened or closed one, for the switcher's button. */
  changed(): void;
}

/** "Sam", "Sam and Alex", "Sam, Alex and Pat". */
const names = (list: readonly string[]) => formatList(list);
/** Saved profiles, counted. */
const savedProfiles = (n: number) => tn(n, "{n} saved profile", "{n} saved profiles");

/** What a file's profile carries, in a line: "3 site accounts · 2 saved site passwords · 5 Site questions answers". */
function carries(p: MovePreviewProfile): string {
  if (!p.details && !p.accounts && !p.done) return t("Nothing saved in it yet");
  const parts = [
    p.details ? t("Details") : "",
    p.accounts ? tn(p.accounts, "{n} site account", "{n} site accounts") : "",
    p.done ? tn(p.done, "{n} site done", "{n} sites done") : "",
    p.passwords ? tn(p.passwords, "{n} saved site password", "{n} saved site passwords") : "",
    p.answers ? tn(p.answers, "{n} Site questions answer", "{n} Site questions answers") : "",
  ].filter(Boolean);
  return parts.join(" · ");
}

/**
 * The profile card's move file (docs/moving-computers.md): Export asks for a passphrase twice,
 * with a hint of how hard it is to guess, and saves the file where the user picks; Import picks a
 * file, asks for its passphrase, then lists its profiles to choose from, each one of the same name
 * as one here kept beside it or put in its place, and the plan's limit said as the choices change.
 * Every step is the main process's; nothing here holds the file or the passphrase past a request.
 */
export function initMoveFile(api: Api, h: H, panel: HTMLElement, opts: Options): MoveFile {
  let showing: "export" | "import" | null = null;

  function close(): void {
    if (!showing) return;
    if (showing === "import") void api.cancelMoveFile();
    showing = null;
    panel.hidden = true;
    panel.replaceChildren();
    opts.changed();
  }

  function show(kind: "export" | "import", ...children: Node[]): void {
    showing = kind;
    panel.hidden = false;
    panel.replaceChildren(...children);
    opts.changed();
    panel.scrollIntoView({ block: "nearest" });
  }

  const errorBox = () => h("div", { className: "form-error", hidden: true, role: "alert" } as Partial<HTMLDivElement>);
  const fail = (box: HTMLElement, err: unknown) => {
    box.textContent = typeof err === "string" ? err : opts.cleanError(err);
    box.hidden = false;
    box.scrollIntoView({ block: "nearest" });
  };
  const passphraseField = (label: string, name: string, autocomplete: AutoFill) => {
    const input = h("input", { type: "password", name, autocomplete, spellcheck: false });
    return { input, field: h("label", { className: "field wide" }, h("span", { textContent: label }), input) };
  };
  const cancelButton = () => {
    const back = h("button", { className: "secondary", type: "button", textContent: t("Cancel") });
    back.addEventListener("click", close);
    return back;
  };

  function openExport(): void {
    const { profiles } = opts.profiles();
    const first = passphraseField(t("Passphrase"), "movePassphrase", "new-password");
    const again = passphraseField(t("Type it again"), "movePassphraseAgain", "new-password");
    const strength = h("div", { className: "strength", hidden: true });
    strength.setAttribute("aria-live", "polite");
    const error = errorBox();
    const go = h("button", { className: "primary", type: "submit", textContent: t("Export…") });
    const form = h("form", { className: "move-form", noValidate: true },
      h("h3", { className: "move-title", textContent: t("Export your profiles") }),
      h("p", { className: "move-text", textContent: tn(profiles.length, "One file with your profile ({names}): its details, passwords, saved site passwords, Site questions answers and which sites have accounts. Gmail isn't in it, so connect Gmail again on the new computer.", "One file with your {n} profiles ({names}): their details, passwords, saved site passwords, Site questions answers and which sites have accounts. Gmail isn't in it, so connect Gmail again on the new computer.", { names: names(profiles.map((p) => p.name)) }) }),
      first.field,
      strength,
      again.field,
      h("p", { className: "field-hint", textContent: t("At least {count} characters. It isn't saved anywhere, and the file can't be opened without it. Keep it somewhere safe, apart from the file.", { count: PASSPHRASE_MIN }) }),
      error,
      h("div", { className: "form-actions" }, cancelButton(), go),
    );
    first.input.addEventListener("input", () => {
      const value = first.input.value;
      strength.hidden = !value;
      if (!value) return;
      const { level, text } = passphraseStrength(value);
      strength.dataset.level = level;
      strength.replaceChildren(h("span", { className: "strength-bar", ariaHidden: "true" }, h("span", {})), h("span", { className: "strength-text" }, h("strong", { textContent: `${tr(STRENGTH_LABELS[level])}.` }), ` ${text}`));
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const problem = passphraseProblem(first.input.value, again.input.value);
      if (problem) {
        fail(error, problem);
        (first.input.value.length < PASSPHRASE_MIN ? first.input : again.input).focus();
        return;
      }
      error.hidden = true;
      go.disabled = true;
      go.textContent = t("Locking…");
      api.exportProfiles(first.input.value, again.input.value).then(
        (saved) => {
          if (!saved) {
            go.disabled = false;
            go.textContent = t("Export…");
            return;
          }
          close();
          opts.log(tn(saved.count, "Exported your profile to \"{file}\". Copy the file to the new computer and import it there with the passphrase.", "Exported your {n} profiles to \"{file}\". Copy the file to the new computer and import it there with the passphrase.", { file: saved.file }));
        },
        (err) => {
          go.disabled = false;
          go.textContent = t("Export…");
          fail(error, err);
        },
      );
    });
    show("export", form);
    first.input.focus();
  }

  function openImport(): void {
    api.chooseMoveFile().then(
      (picked) => {
        if (picked) askPassphrase(picked.file);
      },
      (err) => opts.log(opts.cleanError(err), true),
    );
  }

  function askPassphrase(file: string): void {
    const pass = passphraseField(t("Passphrase"), "moveUnlock", "off");
    const error = errorBox();
    const go = h("button", { className: "primary", type: "submit", textContent: t("Open") });
    const form = h("form", { className: "move-form", noValidate: true },
      h("h3", { className: "move-title", textContent: t("Import profiles") }),
      h("p", { className: "move-text" }, ...tf<Node>("From {file}. Enter the passphrase you chose when you exported it.", { file: h("strong", { textContent: file }) })),
      pass.field,
      error,
      h("div", { className: "form-actions" }, cancelButton(), go),
    );
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!pass.input.value) {
        fail(error, t("Type the passphrase the file was exported with."));
        pass.input.focus();
        return;
      }
      error.hidden = true;
      go.disabled = true;
      go.textContent = t("Opening…");
      api.unlockMoveFile(pass.input.value).then(preview, (err) => {
        go.disabled = false;
        go.textContent = t("Open");
        fail(error, err);
        pass.input.select();
      });
    });
    show("import", form);
    pass.input.focus();
  }

  function preview(view: MoveImportPreview): void {
    const exported = view.exportedAt ? new Date(view.exportedAt) : null;
    const form = importPreview(h, view, {
      title: t("Import profiles"),
      source: [...(exported && !Number.isNaN(exported.getTime())
        ? tf<Node>("From {file}, exported {day}.", { file: h("strong", { textContent: view.file }), day: formatDate(exported, { month: "short", day: "numeric", year: "numeric" }) })
        : tf<Node>("From {file}.", { file: h("strong", { textContent: view.file }) })), ` ${t("Choose what to bring over.")}`],
      gmail: t("Gmail isn't in the file: connect it for each profile on this computer."),
      action: t("Import"),
      busy: t("Importing…"),
      leaveOut: true,
      cancel: cancelButton,
      fail,
      submit: (choices) => api.importMoveFile(choices),
      done: async (result) => {
        showing = null;
        panel.hidden = true;
        panel.replaceChildren();
        await opts.imported(result);
        opts.changed();
        const parts = [result.added.length ? t("added {profiles}", { profiles: names(result.added.map((n) => `"${n}"`)) }) : "", result.replaced.length ? t("replaced {profiles}", { profiles: names(result.replaced.map((n) => `"${n}"`)) }) : ""].filter(Boolean);
        opts.log(t("Imported from \"{file}\": {what}. Connect Gmail for each profile on this computer.", { file: view.file, what: formatList(parts) }));
      },
    });
    show("import", form);
    form.querySelector<HTMLButtonElement>("button[type=submit]")?.focus();
  }

  return { open: () => showing !== null, openExport, openImport, close };
}

/** How an import's preview (importPreview) reads and what its button does: a move file's, or a backup's restore (backup.ts). */
export interface PreviewHow {
  title: string;
  /** Where the profiles come from, under the title. */
  source: Array<Node | string>;
  /** That Gmail isn't brought over, in its own words. */
  gmail: string;
  /** The button's verb ("Import", "Restore") and its words while it works. */
  action: string;
  busy: string;
  /** Whether a profile can be left out (a checkbox each), as a move file's can; a backup's restore brings every one. */
  leaveOut: boolean;
  cancel(): HTMLButtonElement;
  fail(box: HTMLElement, err: unknown): void;
  submit(choices: MoveImportChoice[]): Promise<MoveImported>;
  done(result: MoveImported): Promise<void>;
}

/**
 * The preview of an import: what it holds, a row a profile with what it carries, each one of the
 * same profile as one here kept beside it or put in its place (or, a backup's, the same already),
 * and the plan's limit said as the choices change. Shared by the move file's Import and the
 * backup's Restore.
 */
export function importPreview(h: H, view: MoveImportPreview, how: PreviewHow): HTMLFormElement {
  const choices: MoveImportChoice[] = view.profiles.map((p) => (p.inSync ? "replace" : "add"));
  const error = h("div", { className: "form-error", hidden: true, role: "alert" } as Partial<HTMLDivElement>);
  const limit = h("p", { className: "field-hint" });
  const go = h("button", { className: "primary", type: "submit" });
  const rows = view.profiles.map((p, i) => {
    const box = h("input", { type: "checkbox", checked: true, name: `moveProfile${i}` });
    const title = h("span", {}, h("strong", { textContent: p.name }), h("span", { className: "move-meta", textContent: p.inSync ? t("Already on this computer, the same") : carries(p) }));
    const row = h("div", { className: "move-profile" }, how.leaveOut && !p.inSync ? h("label", { className: "move-check" }, box, title) : h("div", { className: "move-check" }, title));
    let mode: "add" | "replace" = p.inSync ? "replace" : "add";
    if (p.sameAs && !p.inSync) {
      const radio = (value: "add" | "replace", text: string) => {
        const input = h("input", { type: "radio", name: `moveSame${i}`, value, checked: value === "add" });
        input.addEventListener("change", () => {
          mode = value;
          choices[i] = box.checked ? mode : "skip";
          update();
        });
        return h("label", { className: "choice-option" }, input, h("span", { textContent: text }));
      };
      row.append(
        h("p", { className: "move-same" }, ...tf<Node>("This computer has a profile named {profile}.", { profile: h("strong", { textContent: p.sameAs }) })),
        h("div", { className: "choices", role: "radiogroup", ariaLabel: t("What to do with {profile}", { profile: p.name }) } as Partial<HTMLDivElement>, radio("add", t("Keep both")), radio("replace", t("Replace {profile}", { profile: p.sameAs }))),
      );
    }
    box.addEventListener("change", () => {
      choices[i] = box.checked ? mode : "skip";
      row.classList.toggle("off", !box.checked);
      update();
    });
    return row;
  });

  function update(): void {
    const adding = choices.filter((c) => c === "add").length;
    const replacing = choices.filter((c, i) => c === "replace" && !view.profiles[i]!.inSync).length;
    // Only profiles with details count toward the plan's people, as the main process counts them (planImport).
    const total = view.kept + view.profiles.reduce((n, p, i) => n + (choices[i] === "skip" || !p.details ? 0 : choices[i] === "replace" && p.sameAsSaved ? 0 : 1), 0);
    const { max } = view.limit;
    const over = max !== null && total > max;
    limit.classList.toggle("field-error", over);
    limit.classList.toggle("field-hint", !over);
    limit.textContent = max === null
      ? t("This computer will have {profiles}.", { profiles: savedProfiles(total) })
      : over
        ? `${coversNote(view.limit)} ${how.leaveOut ? t("This would make {count} saved here: leave {extra} out, or replace one of the same name.", { count: total, extra: total - max }) : t("This would make {count} saved here: replace one of the same name.", { count: total })}`
        : t("{covers}; this computer will have {profiles}.", { covers: coversNote(view.limit).replace(/[.。]$/, ""), profiles: savedProfiles(total) });
    const count = adding + replacing;
    go.textContent = count ? t("{action} {profiles}", { action: how.action, profiles: tn(count, "{n} profile", "{n} profiles") }) : how.action;
    // A backup's restore of profiles all here already still goes on: this computer then syncs with it.
    go.disabled = (!count && how.leaveOut) || over;
  }

  const form = h("form", { className: "move-form", noValidate: true },
    h("h3", { className: "move-title", textContent: how.title }),
    h("p", { className: "move-text" }, ...how.source),
    h("div", { className: "move-profiles" }, ...rows),
    ...(view.empty.length ? [h("p", { className: "field-hint", textContent: view.empty.length === 1 ? t("This computer's empty profile \"{profile}\" goes: nothing was saved in it.", { profile: view.empty[0]! }) : t("This computer's empty profiles {profiles} go: nothing was saved in them.", { profiles: names(view.empty.map((n) => `"${n}"`)) }) })] : []),
    h("p", { className: "field-hint", textContent: how.gmail }),
    limit,
    error,
    h("div", { className: "form-actions" }, how.cancel(), go),
  );
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    error.hidden = true;
    go.disabled = true;
    go.textContent = how.busy;
    how.submit([...choices]).then(how.done, (err) => {
      update();
      how.fail(error, err);
    });
  });
  update();
  return form;
}
