import { atProfileLimit, profileLimitNote, profilesCount } from "../shared/plan";
import { t, tf, localize, tn } from "../shared/i18n";
import type { Api, ProfileLimit, ProfileRef, ProfilesView } from "../shared/types";
import { initBackup } from "./backup";
import { initMoveFile } from "./moveFile";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

export interface ProfileSwitcher {
  /** Hidden while the profile editor is open, so its edits are never left behind by a switch. */
  setEditing(editing: boolean): void;
  /** A backup's sync changed the profiles: `reload`, the one in use's values or outcomes too. */
  synced(view: ProfilesView, reload: boolean): Promise<void>;
  /** The profiles as the main process has them now: after the editor saved one's details, which then counts toward the plan's people. */
  update(view: ProfilesView): void;
  render(): void;
}

interface Options {
  cleanError(err: unknown): string;
  /** Why the profile in use can't change now (a site is running), or "". */
  why(): string;
  /** How many profiles the plan covers: at it, New blank profile and New copy wait, saying so. */
  limit(): ProfileLimit;
  /** Asks the backend again what the limit is (a limit the owner changed shows): the answer comes as a new limit. */
  refreshLimit(): void;
  /** The profile in use changed: everything shown of the last one is dropped and this one's loaded. */
  switched(view: ProfilesView): Promise<void>;
  /** The profiles changed (one added, renamed or deleted, or another in use), after `switched`. */
  changed(view: ProfilesView): Promise<void>;
  /** A backup's sync changed the profile in use's values or outcomes (not which one is in use): they are shown again. */
  reloaded(): Promise<void>;
  log(message: string, failed?: boolean): void;
}

/**
 * The profile card's switcher: the profile in use, and a menu that lists every saved profile to
 * switch to, then New blank profile, New copy, Rename and Delete, then Export and Import of the
 * move file (moveFile.ts). Where the account has a limit on people, the switcher counts them
 * ("Profiles: 2 of 3", the backend's count of the account's, or this computer's saved ones where more);
 * once they take all it covers (a blank profile doesn't count), the two New items are disabled
 * under a note saying so: a profile past it couldn't be saved. Opening the menu asks the backend
 * again, so a limit the owner raised shows. Adding and renaming ask for a name in the card; deleting asks first,
 * naming the profile, and is never offered for the last one. Every change is made by the main
 * process, which also refuses to switch while a site runs.
 */
export function initProfiles(api: Api, h: H, card: HTMLElement, view: ProfilesView, opts: Options): ProfileSwitcher {
  const switcher = card.querySelector<HTMLElement>("#profile-switcher")!;
  const button = card.querySelector<HTMLButtonElement>("#profile-switch")!;
  const menu = card.querySelector<HTMLElement>("#profile-menu")!;
  const nameForm = card.querySelector<HTMLFormElement>("#profile-name-form")!;
  const confirm = card.querySelector<HTMLElement>("#profile-delete")!;
  const error = card.querySelector<HTMLElement>("#profile-switch-error")!;
  let editing = false;
  /** What the card asks, if anything: a new profile's name (blank or a copy), a new name, or to confirm a delete. */
  let asking: { kind: "add"; copy: boolean } | { kind: "rename" } | { kind: "delete" } | null = null;

  const active = (): ProfileRef => view.profiles.find((p) => p.id === view.active) ?? view.profiles[0]!;

  /** An import or a restore changed the profiles: the card and everything shown of them follow. */
  const imported = async (result: { active: string; profiles: ProfileRef[]; saved: string[]; replaced: string[] }) => {
    const before = active();
    view = { active: result.active, profiles: result.profiles, saved: result.saved };
    // Another profile in use, or this one's values replaced: everything shown of it is loaded again.
    if (result.active !== before.id || result.replaced.includes(before.name)) await opts.switched(view);
    await opts.changed(view);
  };
  const mover = initMoveFile(api, h, card.querySelector<HTMLElement>("#profile-move")!, {
    cleanError: opts.cleanError,
    profiles: () => view,
    imported,
    log: opts.log,
    changed: () => render(),
  });
  const backup = initBackup(api, h, card, {
    cleanError: opts.cleanError,
    editing: () => editing,
    imported,
    resolved: (next, reload) => synced(next, reload),
    log: opts.log,
    changed: () => render(),
    // The backup's panel takes the place of anything else the card asked.
    clear: () => {
      asking = null;
      error.hidden = true;
      mover.close();
    },
  });

  /** A sync (or a conflict chosen) changed the profiles: `reload`, the one in use's values or outcomes too. */
  async function synced(next: ProfilesView, reload: boolean): Promise<void> {
    const before = active();
    view = { active: next.active, profiles: next.profiles, saved: next.saved };
    if (next.active !== before.id) await opts.switched(view);
    else if (reload) await opts.reloaded();
    await opts.changed(view);
    render();
  }

  const fail = (err: unknown) => {
    error.textContent = opts.cleanError(err);
    error.hidden = false;
  };

  /** Runs a change in the main process, and takes the profiles as they are after it. */
  async function change(run: () => Promise<ProfilesView & { notice?: string }>, done: (before: ProfileRef) => string): Promise<boolean> {
    const before = active();
    error.hidden = true;
    try {
      const next = await run();
      const switched = next.active !== view.active;
      view = { active: next.active, profiles: next.profiles, saved: next.saved };
      asking = null;
      if (switched) await opts.switched(view);
      await opts.changed(view);
      opts.log(done(before));
      if (next.notice) opts.log(localize(next.notice), true);
      render();
      return true;
    } catch (err) {
      fail(err);
      render();
      return false;
    }
  }

  function closeMenu(focus = true): void {
    if (menu.hidden) return;
    menu.hidden = true;
    button.setAttribute("aria-expanded", "false");
    if (focus) button.focus();
  }

  function items(): HTMLButtonElement[] {
    return [...menu.querySelectorAll<HTMLButtonElement>(".menu-item:not(:disabled)")];
  }

  function openMenu(): void {
    opts.refreshLimit();
    renderMenu();
    menu.hidden = false;
    fitMenu();
    button.setAttribute("aria-expanded", "true");
    (menu.querySelector<HTMLButtonElement>('[aria-checked="true"]') ?? items()[0])?.focus();
  }

  function item(text: Array<Node | string>, onClick: () => void, props: Partial<HTMLButtonElement> = {}, role = "menuitem"): HTMLButtonElement {
    const el = h("button", { className: "menu-item", type: "button", tabIndex: -1, ...props }, ...text);
    el.setAttribute("role", role);
    el.addEventListener("click", () => {
      closeMenu(false);
      onClick();
    });
    return el;
  }

  function renderMenu(): void {
    const why = opts.why();
    const current = active();
    const label = (name: string) => h("span", { className: "menu-label", textContent: name, title: name });
    const choices = view.profiles.map((p) => {
      const on = p.id === view.active;
      const el = item([h("span", { className: "menu-check", ariaHidden: "true", textContent: on ? "✓" : "" }), label(p.name)], () => {
        if (on) {
          button.focus();
          return;
        }
        void change(() => api.switchProfile(p.id), () => t("Now using the profile \"{profile}\".", { profile: p.name })).then(() => button.focus());
      }, { disabled: !on && !!why, title: on ? t("The profile in use") : why || t("Use {profile}'s profile from now on", { profile: p.name }) }, "menuitemradio");
      el.setAttribute("aria-checked", String(on));
      return el;
    });
    const only = view.profiles.length === 1;
    const sep = h("div", { className: "menu-sep" });
    sep.setAttribute("role", "separator");
    const limit = opts.limit();
    const full = atProfileLimit(limit, view.saved.length) ? profileLimitNote(limit) : "";
    const adds = [
      item([h("span", { className: "menu-check" }), label(t("New blank profile"))], () => ask({ kind: "add", copy: false }), { disabled: !!why || !!full, title: why || full || t("Adds an empty profile and switches to it") }),
      item([h("span", { className: "menu-check" }), label(t("New copy of {profile}", { profile: current.name }))], () => ask({ kind: "add", copy: true }), {
        disabled: !!why || !!full, title: why || full || t("Adds a profile with this one's details, passwords and Site questions answers, and switches to it. Its site outcomes, YOLO history and Gmail connection aren't copied."),
      }),
    ];
    const note = full ? [h("p", { className: "menu-note", id: "profile-limit-note", textContent: full })] : [];
    for (const el of note) el.setAttribute("role", "none");
    if (full) for (const el of adds) el.setAttribute("aria-describedby", "profile-limit-note");
    const actions = [
      ...adds,
      ...note,
      item([h("span", { className: "menu-check" }), label(t("Rename {profile}…", { profile: current.name }))], () => ask({ kind: "rename" })),
      item([h("span", { className: "menu-check" }), label(t("Delete {profile}…", { profile: current.name }))], () => ask({ kind: "delete" }), {
        className: "menu-item danger", disabled: only || !!why, title: only ? t("Your only profile can't be deleted") : why || t("Deletes this profile and everything kept for it, after you confirm"),
      }),
    ];
    const moveSep = h("div", { className: "menu-sep" });
    moveSep.setAttribute("role", "separator");
    const move = [
      item([h("span", { className: "menu-check" }), label(t("Export profiles to a file…"))], () => moveTo(() => mover.openExport()), {
        title: t("Saves your profiles in one file locked with a passphrase you choose, to import on another computer"),
      }),
      item([h("span", { className: "menu-check" }), label(t("Import profiles from a file…"))], () => moveTo(() => mover.openImport()), {
        disabled: !!why, title: why || t("Adds the profiles of a file exported on another computer, after you choose which"),
      }),
    ];
    const backed = backup.menuItem();
    if (backed) move.push(item([h("span", { className: "menu-check" }), label(backed.text)], () => moveTo(backed.open), { title: backed.title }));
    // The profiles scroll in their own list where there are many, so the actions below stay in reach.
    const list = h("div", { className: "menu-choices" }, ...choices);
    list.setAttribute("role", "none");
    menu.replaceChildren(list, sep, ...actions, moveSep, ...move);
  }

  /** The menu ends inside the window however many profiles it lists: its list of them gives way, scrolling. */
  function fitMenu(): void {
    if (menu.hidden) return;
    menu.style.maxHeight = `${Math.max(160, window.innerHeight - menu.getBoundingClientRect().top - 12)}px`;
  }

  /** A name for a new profile that no other has: "Profile 2", or for a copy "Sam copy". */
  function freeName(copy: boolean): string {
    const taken = (name: string) => view.profiles.some((p) => p.name.toLowerCase() === name.toLowerCase());
    const base = copy ? t("{profile} copy", { profile: active().name.slice(0, 35) }) : t("Profile");
    if (copy && !taken(base)) return base;
    let n = copy ? 2 : view.profiles.length + 1;
    while (taken(`${base} ${n}`)) n++;
    return `${base} ${n}`;
  }

  /** Opens the export or the import in the card, in the place of anything else it asked. */
  function moveTo(open: () => void): void {
    asking = null;
    error.hidden = true;
    backup.close();
    render();
    open();
  }

  function ask(next: NonNullable<typeof asking>): void {
    mover.close();
    backup.close();
    asking = next;
    error.hidden = true;
    render();
    if (next.kind === "delete") confirm.querySelector<HTMLButtonElement>(".secondary")?.focus();
    else nameForm.querySelector<HTMLInputElement>("input")?.select();
  }

  function cancel(): void {
    asking = null;
    error.hidden = true;
    render();
    button.focus();
  }

  function renderNameForm(): void {
    if (asking?.kind !== "add" && asking?.kind !== "rename") return;
    const { kind } = asking;
    const copy = asking.kind === "add" && asking.copy;
    const current = active();
    const input = h("input", { name: "profileName", value: kind === "rename" ? current.name : freeName(copy), maxLength: 40, autocomplete: "off", spellcheck: false });
    const back = h("button", { className: "secondary", type: "button", textContent: t("Cancel") });
    const go = h("button", { className: "primary", type: "submit", textContent: kind === "rename" ? t("Rename") : t("Add profile") });
    back.addEventListener("click", cancel);
    const label = kind === "rename" ? t("New name for {profile}", { profile: current.name }) : copy ? t("Name for the copy of {profile}", { profile: current.name }) : t("Name for the new profile");
    nameForm.replaceChildren(
      h("label", { className: "field wide" }, h("span", { textContent: label }), input),
      h("div", { className: "form-actions" }, back, go),
    );
    nameForm.onsubmit = (event) => {
      event.preventDefault();
      go.disabled = true;
      const name = input.value;
      void change(
        () => (kind === "rename" ? api.renameProfile(current.id, name) : api.addProfile(name, copy)),
        () => kind === "rename" ? t("Renamed the profile \"{before}\" to \"{after}\".", { before: current.name, after: active().name })
          : copy ? t("Added the profile \"{profile}\", a copy of \"{copied}\", and switched to it.", { profile: active().name, copied: current.name }) : t("Added the profile \"{profile}\", and switched to it.", { profile: active().name }),
      ).then((ok) => {
        go.disabled = false;
        if (ok) button.focus();
        else input.focus();
      });
    };
  }

  function renderConfirm(): void {
    if (asking?.kind !== "delete") return;
    const current = active();
    const back = h("button", { className: "secondary", type: "button", textContent: t("Cancel") });
    const go = h("button", { className: "secondary danger", type: "button", textContent: t("Delete {profile}", { profile: current.name }), title: t("Delete {profile}", { profile: current.name }) });
    back.addEventListener("click", cancel);
    go.addEventListener("click", () => {
      go.disabled = true;
      void change(() => api.deleteProfile(current.id), () => t("Deleted the profile \"{deleted}\". Now using \"{profile}\".", { deleted: current.name, profile: active().name })).then(() => {
        go.disabled = false;
        button.focus();
      });
    });
    confirm.replaceChildren(
      h("p", {}, ...(navigator.userAgent.includes("Mac")
        ? tf<Node>("Delete the profile {profile}? This removes its details, passwords, Site questions, Gmail connection, site outcomes and YOLO history from this Mac. Its Gmail access is revoked. Accounts it made on sites stay.", { profile: h("strong", { textContent: current.name }) })
        : tf<Node>("Delete the profile {profile}? This removes its details, passwords, Site questions, Gmail connection, site outcomes and YOLO history from this computer. Its Gmail access is revoked. Accounts it made on sites stay.", { profile: h("strong", { textContent: current.name }) }))),
      h("div", { className: "banner-actions" }, back, go),
    );
  }

  function render(): void {
    const current = active();
    switcher.hidden = editing;
    button.disabled = !!asking || mover.open() || backup.open();
    card.querySelector("#profile-switch-name")!.textContent = current.name;
    button.title = t("{profile} is the profile every run uses. Click to switch, add, rename or delete profiles.", { profile: current.name });
    const count = card.querySelector<HTMLElement>("#profile-switch-count")!;
    const limit = opts.limit();
    const counted = profilesCount(limit, view.saved.length);
    count.textContent = counted ?? (view.profiles.length > 1 ? tn(view.profiles.length, "{n} profile", "{n} profiles") : "");
    count.classList.toggle("full", !!counted && atProfileLimit(limit, view.saved.length));
    nameForm.hidden = editing || (asking?.kind !== "add" && asking?.kind !== "rename");
    confirm.hidden = editing || asking?.kind !== "delete";
    if (editing) error.hidden = true;
    // Built when asked, not on every render, so a status update never resets what is typed.
    if (nameForm.hidden) nameForm.replaceChildren();
    else if (!nameForm.childElementCount) renderNameForm();
    if (confirm.hidden) confirm.replaceChildren();
    else if (!confirm.childElementCount) renderConfirm();
    backup.render();
    if (!menu.hidden) {
      const focused = (document.activeElement as HTMLElement | null)?.textContent;
      renderMenu();
      [...menu.querySelectorAll<HTMLButtonElement>(".menu-item")].find((el) => el.textContent === focused)?.focus();
    }
  }

  button.addEventListener("click", () => (menu.hidden ? openMenu() : closeMenu()));
  button.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    openMenu();
  });
  menu.addEventListener("keydown", (event) => {
    const list = items();
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    const to = { ArrowDown: (at + 1) % list.length, ArrowUp: (at - 1 + list.length) % list.length, Home: 0, End: list.length - 1 }[event.key];
    if (to !== undefined) {
      event.preventDefault();
      list[to]?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeMenu();
    } else if (event.key === "Tab") {
      closeMenu(false);
    }
  });
  window.addEventListener("resize", fitMenu);
  // A click anywhere else closes the menu, as a native one does.
  document.addEventListener("mousedown", (event) => {
    if (!switcher.contains(event.target as Node)) closeMenu(false);
  });
  card.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && (asking || mover.open() || backup.open())) {
      event.preventDefault();
      event.stopPropagation();
      if (mover.open() || backup.open()) {
        mover.close();
        backup.close();
        button.focus();
      } else cancel();
    }
  });
  render();

  return {
    setEditing(next) {
      if (next !== editing) api.backupEditing(next);
      editing = next;
      if (editing) {
        closeMenu(false);
        asking = null;
        if (mover.open()) mover.close();
        backup.close();
      }
      render();
    },
    synced,
    update(next) {
      view = { active: next.active, profiles: next.profiles, saved: next.saved };
      render();
    },
    render,
  };
}
