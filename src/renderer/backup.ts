import { PASSPHRASE_MIN, passphraseProblem, passphraseStrength, STRENGTH_LABELS } from "../shared/passphrase";
import { t, tf, formatDate, formatDateTime, formatList, formatNumber, formatTime, localize, tr } from "../shared/i18n";
import type { Api, BackupChoice, BackupConflictView, BackupVersionView, BackupView, MoveImported, MoveImportPreview, ProfilesView } from "../shared/types";
import { importPreview } from "./moveFile";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/** What the profile card's menu offers of the backup, as it stands: [its words, what it opens, its tooltip]. */
export type BackupItem = { text: string; open: () => void; title: string };

export interface BackupCard {
  /** Whether a step of the backup is open in the card. */
  open(): boolean;
  close(): void;
  /** The profile menu's backup item, by the backup's state; null where there is none to offer. */
  menuItem(): BackupItem | null;
  /** Shows the backup's line and conflicts as they are now: after the profiles changed, or the editor opened or closed. */
  render(): void;
}

interface Options {
  cleanError(err: unknown): string;
  /** Whether the profile editor is open: the backup's line hides with the switcher. */
  editing(): boolean;
  /** The restore changed the profiles: the card and everything shown of them follow. */
  imported(result: MoveImported): Promise<void>;
  /** A conflict was chosen: the profiles as they are now. */
  resolved(view: ProfilesView, reload: boolean): Promise<void>;
  log(message: string, failed?: boolean): void;
  /** A step opened or closed, for the switcher's button. */
  changed(): void;
  /** Opens the backup's panel in the place of anything else the card asked. */
  clear(): void;
}

/** "just now", "5 min ago", "2:04 PM", "Oct 15, 2:04 PM": when, as a line in the card says it. */
export function since(iso: string, now = Date.now()): string {
  const at = new Date(iso);
  const ms = now - at.getTime();
  if (Number.isNaN(ms)) return "";
  if (ms < 60_000) return t("just now");
  if (ms < 60 * 60_000) return t("{minutes} min ago", { minutes: Math.floor(ms / 60_000) });
  const time = formatTime(at);
  return new Date(now).toDateString() === at.toDateString() ? t("at {time}", { time }) : t("{day}, {time}", { day: formatDate(at, { month: "short", day: "numeric" }), time });
}

/** "Oct 15, 2026, 2:04 PM", or with its seconds ("2:04:31 PM") to tell it from another of the same minute. */
function when(iso: string, seconds = false): string {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? "" : formatDateTime(at, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", ...(seconds ? { second: "2-digit" } : {}) });
}

/** A size in words: "84 KB", "1.2 MB". */
function size(bytes: number): string {
  return bytes < 1024 * 1024 ? t("{size} KB", { size: Math.max(1, Math.round(bytes / 1024)) }) : t("{size} MB", { size: formatNumber(bytes / 1024 / 1024, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) });
}

/**
 * The profile card's backup (docs/moving-computers.md, "Backup"; the main process's backupSync.ts):
 * a line under the switcher saying how it stands (backed up when, the account's backup to restore
 * here, its passphrase to type again, what went wrong), a banner for each profile changed on two
 * computers, kept twice, to choose from, and its steps in a panel of the card, as the move file's:
 * turning it on (a passphrase twice, what losing it means said plainly, and agreed to), restoring it
 * here (its passphrase, then its profiles beside this computer's), Back up now, an earlier backup
 * restored, and stopping or deleting it. Every step is the main process's.
 */
export function initBackup(api: Api, h: H, card: HTMLElement, opts: Options): BackupCard {
  const line = card.querySelector<HTMLElement>("#profile-backup")!;
  const conflicts = card.querySelector<HTMLElement>("#profile-conflicts")!;
  const panel = card.querySelector<HTMLElement>("#profile-backup-panel")!;
  let view: BackupView = { state: "loading" };
  let showing = false;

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
  const button = (text: string, className: string, onClick: () => void, type: "button" | "submit" = "button") => {
    const el = h("button", { className, type, textContent: text });
    if (type === "button") el.addEventListener("click", onClick);
    return el;
  };
  const cancelButton = () => button(t("Cancel"), "secondary", close);

  function close(): void {
    if (!showing) return;
    void api.cancelBackupRestore();
    hide();
  }

  /** The panel closed, its step done or cancelled: the line shows again. */
  function hide(): void {
    showing = false;
    panel.hidden = true;
    panel.replaceChildren();
    renderLine();
    opts.changed();
  }

  function show(...children: Node[]): void {
    if (!showing) opts.clear();
    showing = true;
    panel.hidden = false;
    panel.replaceChildren(...children);
    renderLine();
    opts.changed();
    panel.scrollIntoView({ block: "nearest" });
  }

  /** The backup's view as it changes: its line, its conflicts, and an open panel that no longer fits it closed. */
  function take(next: BackupView): void {
    view = next;
    render();
  }

  function openTurnOn(): void {
    const first = passphraseField(t("Backup passphrase"), "backupPassphrase", "new-password");
    const again = passphraseField(t("Type it again"), "backupPassphraseAgain", "new-password");
    const strength = h("div", { className: "strength", hidden: true });
    strength.setAttribute("aria-live", "polite");
    const agree = h("input", { type: "checkbox", name: "backupAgree" });
    const error = errorBox();
    const go = button(t("Turn on backup"), "primary", () => undefined, "submit");
    go.disabled = true;
    const form = h("form", { className: "move-form", noValidate: true },
      h("h3", { className: "move-title", textContent: t("Back up your profiles") }),
      h("p", { className: "move-text", textContent: t("Your profiles are backed up to OneProfile, encrypted on this computer with a passphrase you choose, so no one can read them without it, OneProfile included. They stay in sync on your account's computers, and a new computer gets them back once you sign in and type the passphrase.") }),
      first.field,
      strength,
      again.field,
      h("p", { className: "field-hint", textContent: t("At least {count} characters. Gmail connections aren't backed up: connect Gmail on each computer.", { count: PASSPHRASE_MIN }) }),
      h("div", { className: "backup-warning", role: "note" },
        h("strong", { textContent: t("If you forget this passphrase, your backup can't be restored.") }),
        ` ${t("Not by you, and not by OneProfile, which never has it. Write it down and keep it somewhere safe.")}`),
      h("label", { className: "move-check backup-agree" }, agree, h("span", { textContent: t("I understand that without the passphrase the backup is lost.") })),
      error,
      h("div", { className: "form-actions" }, cancelButton(), go),
    );
    first.input.addEventListener("input", () => {
      const value = first.input.value;
      strength.hidden = !value;
      if (!value) return;
      const { level, text } = passphraseStrength(value, "backup");
      strength.dataset.level = level;
      strength.replaceChildren(h("span", { className: "strength-bar", ariaHidden: "true" }, h("span", {})), h("span", { className: "strength-text" }, h("strong", { textContent: `${tr(STRENGTH_LABELS[level])}.` }), ` ${text}`));
    });
    agree.addEventListener("change", () => (go.disabled = !agree.checked));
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
      go.textContent = t("Backing up…");
      api.turnOnBackup(first.input.value, again.input.value).then(
        (next) => {
          hide();
          take(next);
          opts.log(t("Backup is on: your profiles are backed up, encrypted with your passphrase. Restore them on another computer with it."));
        },
        (err) => {
          go.disabled = !agree.checked;
          go.textContent = t("Turn on backup");
          fail(error, err);
        },
      );
    });
    show(form);
    first.input.focus();
  }

  function openUnlock(): void {
    const pass = passphraseField(t("Backup passphrase"), "backupUnlock", "off");
    const error = errorBox();
    const go = button(t("Open"), "primary", () => undefined, "submit");
    const updated = view.state === "available" ? when(view.updatedAt) : "";
    const forgot = button(t("Forgot the passphrase?"), "link", () => openForgot());
    const form = h("form", { className: "move-form", noValidate: true },
      h("h3", { className: "move-title", textContent: t("Restore your backup") }),
      h("p", { className: "move-text" }, view.state === "locked" ? localize(view.message) : updated ? t("Your account's profiles were backed up {when}. Type the backup's passphrase to bring them to this computer and keep them in sync.", { when: updated }) : t("Your account's profiles were backed up. Type the backup's passphrase to bring them to this computer and keep them in sync.")),
      pass.field,
      error,
      h("div", { className: "form-actions" }, cancelButton(), go),
      h("p", { className: "backup-forgot" }, forgot),
    );
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!pass.input.value) {
        fail(error, t("Type your backup's passphrase."));
        pass.input.focus();
        return;
      }
      error.hidden = true;
      go.disabled = true;
      go.textContent = t("Opening…");
      api.unlockBackup(pass.input.value).then(
        (preview) => restorePreview(preview, "restore"),
        (err) => {
          go.disabled = false;
          go.textContent = t("Open");
          fail(error, err);
          pass.input.select();
        },
      );
    });
    show(form);
    pass.input.focus();
  }

  /** The restore's (or an earlier backup's) profiles beside this computer's, to bring over as chosen. */
  function restorePreview(preview: MoveImportPreview, kind: "restore" | "version"): void {
    const made = preview.exportedAt ? when(preview.exportedAt) : "";
    const from = preview.file
      ? made ? tf<Node>("Backed up from {computer}, {when}.", { computer: h("strong", { textContent: preview.file }), when: made }) : tf<Node>("Backed up from {computer}.", { computer: h("strong", { textContent: preview.file }) })
      : [made ? t("Backed up {when}.", { when: made }) : ""];
    const form = importPreview(h, preview, {
      title: kind === "restore" ? t("Restore your backup") : t("Restore an earlier backup"),
      source: [...from, ` ${kind === "restore" ? t("Every profile in it comes to this computer and stays in sync.") : t("Choose what to bring back: your next backup keeps it.")}`],
      gmail: t("Gmail isn't in the backup: connect it for each profile on this computer."),
      action: t("Restore"),
      busy: t("Restoring…"),
      leaveOut: kind === "version",
      cancel: cancelButton,
      fail,
      submit: (choices) => (kind === "restore" ? api.restoreBackup(choices) : api.restoreBackupVersion(choices)),
      done: async (result) => {
        hide();
        await opts.imported(result);
        const quoted = (names: string[]) => names.map((n) => `"${n}"`).join(", ");
        const parts = [result.added.length ? t("added {profiles}", { profiles: quoted(result.added) }) : "", result.replaced.length ? t("replaced {profiles}", { profiles: quoted(result.replaced) }) : ""].filter(Boolean);
        const what = formatList(parts);
        opts.log(kind === "restore"
          ? what ? t("Restored your backup: {what}. This computer keeps it in sync from now on; connect Gmail for each profile here.", { what }) : t("Restored your backup. This computer keeps it in sync from now on; connect Gmail for each profile here.")
          : t("Restored from the earlier backup: {what}.", { what: what || t("nothing changed") }));
        take(await api.backupStatus());
      },
    });
    show(form);
    form.querySelector<HTMLButtonElement>("button[type=submit]")?.focus();
  }

  /** The passphrase is lost: a new backup in its place, the old one deleted, the profiles here kept. */
  function openForgot(): void {
    const error = errorBox();
    const go = button(t("Delete it and start over"), "secondary danger", () => {
      go.disabled = true;
      api.deleteBackup().then(
        (next) => {
          take(next);
          opts.log(t("Your old backup was deleted. Turn backup on again with a new passphrase to back up this computer's profiles."));
          openTurnOn();
        },
        (err) => {
          go.disabled = false;
          fail(error, err);
        },
      );
    });
    show(h("div", { className: "move-form" },
      h("h3", { className: "move-title", textContent: t("Forgot the passphrase?") }),
      h("p", { className: "move-text", textContent: t("Without it, no one can open your backup, OneProfile included. You can delete it and start a new one from this computer's profiles: the profiles on your other computers stay on them, and they back up again once the new passphrase is typed there.") }),
      error,
      h("div", { className: "form-actions" }, button(t("Back"), "secondary", openUnlock), go),
    ));
  }

  function openSettings(): void {
    const error = errorBox();
    const state = view.state === "on" ? view : null;
    const status = state?.problem ? localize(state.problem) : state?.syncing ? t("Backing up…") : state?.syncedAt ? t("Last backed up {when}.", { when: when(state.syncedAt) }) : t("Not backed up yet.");
    const now = button(t("Back up now"), "secondary", () => {
      now.disabled = true;
      now.textContent = t("Backing up…");
      api.backUpNow().then(
        (next) => {
          take(next);
          openSettings();
        },
        (err) => {
          now.disabled = false;
          now.textContent = t("Back up now");
          fail(error, err);
        },
      );
    });
    const stop = button(t("Stop backing up on this computer"), "link", () => {
      api.stopBackup().then(
        (next) => {
          close();
          take(next);
          opts.log(t("This computer no longer backs up. Your backup stays for your other computers: restore it here again with its passphrase."));
        },
        (err) => fail(error, err),
      );
    });
    const remove = button(t("Delete backup…"), "link danger", openDelete);
    show(h("div", { className: "move-form" },
      h("h3", { className: "move-title", textContent: t("Backup") }),
      h("p", { className: `move-text${state?.problem ? " backup-problem" : ""}`, textContent: status }),
      h("p", { className: "move-text", textContent: t("Your profiles are encrypted on this computer with your backup passphrase before they're backed up: OneProfile can't read them. Changes are backed up as you make them, and your account's other computers keep in sync.") }),
      error,
      h("div", { className: "backup-actions" }, now, button(t("Restore an earlier backup…"), "secondary", openVersions)),
      h("div", { className: "backup-links" }, stop, remove),
      h("div", { className: "form-actions" }, button(t("Done"), "primary", close)),
    ));
    now.focus();
  }

  function openDelete(): void {
    const error = errorBox();
    const go = button(t("Delete backup"), "secondary danger", () => {
      go.disabled = true;
      api.deleteBackup().then(
        (next) => {
          close();
          take(next);
          opts.log(t("Your backup was deleted from OneProfile, every earlier version too. Your profiles stay on your computers."));
        },
        (err) => {
          go.disabled = false;
          fail(error, err);
        },
      );
    });
    show(h("div", { className: "move-form" },
      h("h3", { className: "move-title", textContent: t("Delete your backup?") }),
      h("p", { className: "move-text", textContent: t("It is deleted from OneProfile's servers for good, every earlier version too, and none of your computers backs up until backup is turned on again. The profiles on your computers stay on them.") }),
      error,
      h("div", { className: "form-actions" }, button(t("Cancel"), "secondary", openSettings), go),
    ));
    go.focus();
  }

  function openVersions(): void {
    const error = errorBox();
    const list = h("div", { className: "move-profiles backup-versions" }, h("p", { className: "move-text", textContent: t("Loading your backups…") }));
    const go = button(t("Open"), "primary", () => undefined, "submit");
    go.disabled = true;
    const form = h("form", { className: "move-form", noValidate: true },
      h("h3", { className: "move-title", textContent: t("Restore an earlier backup") }),
      h("p", { className: "move-text", textContent: t("Each backup is kept 30 days after a newer one replaces it. Open one to choose which of its profiles to bring back.") }),
      list,
      error,
      h("div", { className: "form-actions" }, button(t("Back"), "secondary", openSettings), go),
    );
    let picked: string | null = null;
    api.backupVersions().then(
      (versions: BackupVersionView[]) => {
        const earlier = versions.filter((v) => !v.latest);
        if (!earlier.length) {
          list.replaceChildren(h("p", { className: "move-text", textContent: t("There's no earlier backup yet: only the one now.") }));
          return;
        }
        // Backups of the same minute are told apart by their seconds.
        const minutes = earlier.map((v) => when(v.updatedAt));
        list.replaceChildren(...earlier.map((v, i) => {
          const radio = h("input", { type: "radio", name: "backupVersion", value: v.versionId });
          radio.addEventListener("change", () => {
            picked = v.versionId;
            go.disabled = false;
          });
          if (i === 0) {
            radio.checked = true;
            picked = v.versionId;
            go.disabled = false;
          }
          const same = minutes.filter((m) => m === minutes[i]).length > 1;
          return h("label", { className: "move-profile move-check" }, radio, h("span", {}, h("strong", { textContent: when(v.updatedAt, same) }), h("span", { className: "move-meta", textContent: size(v.size) })));
        }));
      },
      (err) => {
        list.replaceChildren();
        fail(error, err);
      },
    );
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!picked) return;
      error.hidden = true;
      go.disabled = true;
      go.textContent = t("Opening…");
      api.openBackupVersion(picked).then(
        (preview) => restorePreview(preview, "version"),
        (err) => {
          go.disabled = false;
          go.textContent = t("Open");
          fail(error, err);
        },
      );
    });
    show(form);
  }

  /** A banner for a profile kept twice, with its three choices. */
  function conflictBanner(c: BackupConflictView): HTMLElement {
    const error = errorBox();
    const choose = (choice: BackupChoice, done: string) => () => {
      for (const b of banner.querySelectorAll("button")) b.disabled = true;
      api.resolveBackupConflict(c.copy.id, choice).then(
        async (profiles) => {
          await opts.resolved(profiles, choice === "copy");
          opts.log(done);
          take(await api.backupStatus());
        },
        (err) => {
          for (const b of banner.querySelectorAll("button")) b.disabled = false;
          fail(error, err);
        },
      );
    };
    const keep = (name: string, className: string, choice: BackupChoice, done: string) => {
      const el = button(t("Keep {profile}", { profile: name }), className, choose(choice, done));
      el.title = t("Keep {profile}", { profile: name });
      return el;
    };
    const banner = h("div", { className: "banner confirm backup-conflict", role: "group", ariaLabel: t("{profile} was changed on two computers", { profile: c.kept.name }) } as Partial<HTMLDivElement>,
      h("p", {}, ...tf<Node>("{kept} was changed on two computers before they synced, so both versions are kept: {copy} has the changes made on {computer}. Switch between them in the profile menu to compare, then keep the one you want.", { kept: h("strong", { textContent: c.kept.name }), copy: h("strong", { textContent: c.copy.name }), computer: c.by })),
      error,
      h("div", { className: "backup-choices" },
        keep(c.kept.name, "primary", "kept", t("Kept \"{kept}\", and deleted \"{copy}\".", { kept: c.kept.name, copy: c.copy.name })),
        keep(c.copy.name, "secondary", "copy", t("Kept \"{copy}\"'s details as \"{kept}\", and deleted the copy.", { kept: c.kept.name, copy: c.copy.name })),
        button(t("Keep both"), "link", choose("both", t("Kept both \"{kept}\" and \"{copy}\".", { kept: c.kept.name, copy: c.copy.name })))),
    );
    return banner;
  }

  /** The line under the switcher: how the backup stands, and its one step. */
  function renderLine(): void {
    const say = (text: string, action: string, onClick: () => void) => [h("span", { className: "backup-text", textContent: text }), button(action, "link", onClick)];
    let parts: Node[] = [];
    let tone = "";
    if (view.state === "off") parts = say(t("Not backed up"), t("Turn on backup"), openTurnOn);
    else if (view.state === "available") {
      tone = "info";
      parts = say(t("Your account has a backup"), t("Restore it here"), openUnlock);
    } else if (view.state === "locked") {
      tone = "warn";
      parts = say(t("Backup paused: its passphrase is needed"), t("Type it"), openUnlock);
    } else if (view.state === "on") {
      if (view.problem) {
        tone = "warn";
        parts = say(localize(view.problem), t("Try again"), () => void api.backUpNow().then(take, (err) => opts.log(opts.cleanError(err), true)));
      } else parts = say(view.syncing ? t("Backing up…") : view.syncedAt ? t("Backed up {when}", { when: since(view.syncedAt) }) : t("Backup is on"), t("Backup…"), openSettings);
    }
    line.hidden = !parts.length || opts.editing() || showing;
    line.className = `backup-line${tone ? ` ${tone}` : ""}`;
    line.replaceChildren(...parts);
  }

  function render(): void {
    renderLine();
    const list = view.state === "on" && !opts.editing() ? view.conflicts : [];
    conflicts.hidden = !list.length;
    conflicts.replaceChildren(...list.map(conflictBanner));
    // A step that no longer fits how the backup stands (turned on or deleted elsewhere) closes.
    if (showing && (view.state === "loading" || view.state === "unavailable")) close();
  }

  api.onBackup(take);
  void api.backupStatus().then(take);
  // "Backed up 5 min ago" stays true as the minutes pass.
  setInterval(() => {
    if (view.state === "on") renderLine();
  }, 30_000);

  return {
    open: () => showing,
    close,
    menuItem() {
      if (view.state === "off") return { text: t("Back up to OneProfile…"), open: openTurnOn, title: t("Backs up your profiles, encrypted with a passphrase you choose, and keeps them in sync on your account's computers") };
      if (view.state === "available" || view.state === "locked") return { text: t("Restore from your backup…"), open: openUnlock, title: t("Brings your account's backed-up profiles to this computer, with the backup's passphrase") };
      if (view.state === "on") return { text: t("Backup…"), open: openSettings, title: t("Back up now, restore an earlier backup, or stop backing up") };
      return null;
    },
    render,
  };
}
