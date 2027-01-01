import { msg } from "../shared/i18n";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { passphraseProblem } from "../shared/passphrase";
import type { BackupChoice, BackupView, BackupVersionView, MoveImportChoice, MoveImported, MoveImportPreview, ProfileLimit, ProfilesView } from "../shared/types";
import { ApiError } from "./api/apiClient";
import { type BackupService, UploadConflict } from "./api/backupService";
import { BackupError, type BackupKey, type BackupPayload, keyFor, newBackupKey, openBackup, sealBackup } from "./backup";
import { canonical, type Conflict, mergeContent, mergeLedgers, planSync, sameProfile, type Snapshot, type SyncedProfile, type SyncPlan } from "./backupMerge";
import { writeAtomic } from "./files";
import { type ImportMatch, type MovePayload, planImport, previewImport, type ProfileHere } from "./moveFile";
import type { Kdf } from "./passphraseSeal";
import { addSynced, importProfiles, profileId, profilesHere, profilesView, profileStore, ProfileUnreadable, type SyncedContent, syncedProfiles, updateSynced, type Vault } from "./profiles";
import { readWelcomeAgain } from "./welcomeOffers";

/**
 * The account's backup, kept in sync with this computer's profiles (docs/moving-computers.md,
 * "Backup"): turned on with a passphrase (backup.ts seals each upload with the key made from it),
 * restored on another computer with the same passphrase, and from then on synced both ways. Only the
 * app's own process syncs, while it is open for the account.
 *
 * A sync downloads the backup where another computer changed it since this one last synced (its
 * ETag), merges it with this computer's profiles three ways (backupMerge.ts: nothing changed on both
 * is lost, a conflict keeps both), applies what changed with each profile's files locked, and
 * uploads the result where it differs, naming the version it replaces: S3 refuses it where another
 * computer's upload came first, and the sync starts over with that one. It runs a little after the
 * profiles change (QUIET, never more than MAX_WAIT after the first change, so a long YOLO run is
 * backed up as it goes), every few minutes for the other computers' changes, as the window is
 * focused, and at Back up now. What changes the profile in use waits while its editor is open, and
 * removing it waits while a site runs.
 *
 * What this computer keeps of it, encrypted with the computer's key as the profiles are, in
 * userData/backup/<account id>.bin: which backup, the key (never the passphrase), the version last
 * synced, the profiles as they were then (the merge's base), and the conflicts not yet chosen.
 */

export interface BackupSyncDeps {
  /** The backend's backup routes, or null in a build without a backend. */
  service(): BackupService | null;
  /** Where each account's sync is kept: userData/backup. */
  dir: string;
  vault: Vault;
  /** The account whose profiles are in use, or null while none is (profilesAccount). */
  account(): string | null;
  /** This computer's name, which a conflict's copy is named for on the others. */
  computer(): Promise<string>;
  appVersion: string;
  /** Whether the profile editor is open, and whether a site (or a YOLO run, a health check) runs. */
  busy(): { editing: boolean; running: boolean };
  /** Throws why the profile in use can't be replaced now: a site is running. */
  canChangeProfile(): void;
  /** Deletes profile `localId` as the user does: its Gmail access revoked, its browser storage cleared; another put in use where it was. */
  remove(localId: string): Promise<void>;
  /** The profile in use is another, or its values were replaced by a restore: the panel is made again for it. */
  profileChanged(): void;
  /** Clears the browser storage of profiles a restore removed. */
  clearStorage(partitions: readonly string[]): Promise<void>;
  /** A sync changed the profiles: the sidebar shows them again, `reload` the one in use's values and outcomes too. */
  synced(view: ProfilesView, reload: boolean): void;
  /** Tells the user, in the Activity log. */
  notice(message: string, failed?: boolean): void;
  /** The backup's view changed. */
  status(view: BackupView): void;
  /** How many profiles the plan covers, for a restore (AccessGate.profileLimit, asked again). */
  limit(): Promise<ProfileLimit>;
  now?(): Date;
  /** The app's log: what a sync did, never a profile's name or value. */
  log?(line: string): void;
  timings?: Partial<typeof TIMINGS>;
}

const TIMINGS = {
  /** How long the profiles stay unchanged before they are backed up. */
  quietMs: 20_000,
  /** The longest a change waits to be backed up, however often more come (a YOLO run's outcomes). */
  maxWaitMs: 10 * 60_000,
  /** How often the backup is checked for the other computers' changes. */
  checkEveryMs: 5 * 60_000,
  /** How soon a sync that failed or waited is tried again. */
  retryMs: 60_000,
  /** The window focused this long after the last check checks again. */
  focusMs: 60_000,
};

/** What this computer keeps of its sync with the account's backup. */
interface Kept {
  version: 1;
  backupId: string;
  kdf: Kdf;
  /** The key, base64. */
  key: string;
  /** The ETag of the version last synced. */
  etag: string;
  syncedAt: string | null;
  /** The profiles and conflicts as that version holds them: the merge's base. */
  base: Snapshot;
  /** The conflicts not yet chosen, as this computer has them. */
  conflicts: Conflict[];
}

/** What a restore opened: the backup's newest version (to sync with it), or an earlier one (to bring back from it). */
interface Opened {
  kind: "restore" | "version";
  account: string;
  payload: BackupPayload;
  key: BackupKey;
  etag: string;
  limit: ProfileLimit;
  matching: ImportMatch;
}

/** A profile changed under the sync as it applied: it starts over. */
class Raced extends Error {}

/** A profile as a backup holds it, from this computer's. */
const held = ({ id, name, profile, ledger }: SyncedContent | SyncedProfile): SyncedProfile => ({ id, name, profile, ledger });

/** Whether two snapshots hold the same, whatever order each lists its profiles and conflicts in: two computers never upload in turn for an order. */
function sameSnapshot(a: Snapshot, b: Snapshot): boolean {
  const sorted = (s: Snapshot) => ({
    profiles: [...s.profiles].map(held).sort((x, y) => (x.id < y.id ? -1 : 1)),
    conflicts: s.conflicts.map((c) => `${c.kept}\n${c.copy}`).sort(),
  });
  return canonical(sorted(a)) === canonical(sorted(b));
}

/** Why a sync, or turning backup on, didn't work, in the user's words. */
function problemOf(err: unknown): string {
  if (err instanceof BackupError || err instanceof ProfileUnreadable) return err.message;
  if (err instanceof ApiError) {
    if (err.kind === "network" || err.kind === "timeout") return msg("Can't reach OneProfile, so the latest changes aren't backed up yet. It's tried again in a while.");
    if (err.code === "backup_too_large") return msg("Your profiles are too big to back up (more than 32 MB).");
    if (err.code === "device_unregistered") return msg("Backup waits until this computer is one of your account's computers.");
    if (err.code === "account_expired" || err.code === "account_disabled" || err.code === "terms_required") return msg("Backup is paused while your account can't use OneProfile: the Account card says why.");
    if (err.code === "update_required") return msg("Backup is paused until OneProfile is updated.");
  }
  return msg("The backup didn't work just now. It's tried again in a while.");
}

/** A backup's profiles as an import reads them (moveFile.ts), each with its sync id. */
function movePayload(payload: BackupPayload): MovePayload & { profiles: SyncedProfile[] } {
  return { exportedAt: payload.savedAt, appVersion: payload.appVersion, profiles: payload.profiles };
}

export class BackupSync {
  private readonly timings: typeof TIMINGS;
  /** The account whose sync is loaded, and what this computer keeps of it (null: not syncing). */
  private account: string | null = null;
  private kept: Kept | null = null;
  private view: BackupView = { state: "loading" };
  private opened: Opened | null = null;
  /** The sync going on, and whether another is asked for once it ends. */
  private running: Promise<void> | null = null;
  private again = false;
  /** A sync waited for the editor or a run: it is tried again once they end. */
  private waiting = false;
  private timer: NodeJS.Timeout | null = null;
  private every: NodeJS.Timeout | null = null;
  private firstChange: number | null = null;
  private checkedAt = 0;
  /** The sync is writing the profiles itself: what it writes isn't a change to back up again. */
  private applying = false;

  constructor(private readonly deps: BackupSyncDeps) {
    this.timings = { ...TIMINGS, ...deps.timings };
  }

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  private log(line: string): void {
    this.deps.log?.(`BACKUP ${line}`);
  }

  /** The backup as this computer stands with it now. */
  current(): BackupView {
    return this.view;
  }

  private show(view: BackupView): void {
    this.view = view;
    this.deps.status(view);
  }

  /** The view of a sync that is on: when it last synced, what went wrong last, and the conflicts to choose, by this computer's profiles. */
  private onView(problem: string | null, syncing = false): BackupView {
    const kept = this.kept!;
    const here = new Map(profilesHere().map((p) => [p.syncId, p]));
    const conflicts = kept.conflicts.flatMap((c) => {
      const [k, copy] = [here.get(c.kept), here.get(c.copy)];
      return k && copy ? [{ kept: { id: k.id, name: k.name }, copy: { id: copy.id, name: copy.name }, by: c.by }] : [];
    });
    return { state: "on", syncedAt: kept.syncedAt, syncing, problem, conflicts };
  }

  private file(account: string): string {
    return path.join(this.deps.dir, `${account}.bin`);
  }

  private load(account: string): Kept | null {
    const file = this.file(account);
    if (!existsSync(file)) return null;
    try {
      const kept = JSON.parse(this.deps.vault.decrypt(readFileSync(file))) as Kept;
      if (kept?.version !== 1 || typeof kept.backupId !== "string" || typeof kept.key !== "string" || typeof kept.etag !== "string" || !kept.base || !Array.isArray(kept.base.profiles)) throw new Error("not a backup's sync");
      return { ...kept, conflicts: Array.isArray(kept.conflicts) ? kept.conflicts : [] };
    } catch (err) {
      if ((err as { code?: unknown }).code === "VAULT_UNAVAILABLE") throw err;
      // Unreadable: this computer syncs again once the passphrase is typed.
      this.log("its sync couldn't be read; set aside");
      rmSync(file, { force: true });
      return null;
    }
  }

  private save(): void {
    if (!this.account || !this.kept) return;
    mkdirSync(this.deps.dir, { recursive: true });
    writeAtomic(this.file(this.account), this.deps.vault.encrypt(JSON.stringify(this.kept)));
  }

  /** This computer stops syncing: what it kept of the backup is deleted. */
  private forget(): void {
    if (this.account) rmSync(this.file(this.account), { force: true });
    this.kept = null;
    this.stopTimers();
  }

  private keyOf(kept: Kept): BackupKey {
    return { backupId: kept.backupId, kdf: kept.kdf, key: Buffer.from(kept.key, "base64") };
  }

  private stopTimers(): void {
    if (this.timer) clearTimeout(this.timer);
    if (this.every) clearInterval(this.every);
    this.timer = this.every = null;
    this.firstChange = null;
  }

  private arm(ms: number): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.firstChange = null;
      // Syncing, a sync; not yet, whether there is a backup, asked again (it couldn't be).
      void (this.kept ? this.sync() : this.refresh());
    }, ms);
    this.timer.unref?.();
  }

  private startChecking(): void {
    if (this.every) return;
    this.every = setInterval(() => void this.sync(), this.timings.checkEveryMs);
    this.every.unref?.();
  }

  /** The app opened for `account` (or none): its sync loaded and run, or the backup asked for. */
  open(account: string | null): void {
    if (account === this.account) return;
    this.stopTimers();
    this.opened = null;
    this.account = account;
    this.kept = account ? this.load(account) : null;
    this.waiting = false;
    if (!account) return this.show({ state: "loading" });
    if (this.kept) {
      this.show(this.onView(null));
      this.startChecking();
    }
    void this.refresh();
  }

  /** Asks again: the sync, where this computer syncs; whether there is a backup, where it doesn't. */
  async refresh(): Promise<BackupView> {
    if (this.kept) {
      await this.sync();
      return this.view;
    }
    const account = this.account;
    const service = this.deps.service();
    if (!account || !service) {
      this.show({ state: "unavailable", message: service ? msg("Sign in to your OneProfile account to back up your profiles.") : msg("This build of OneProfile has no backend to back up to.") });
      return this.view;
    }
    try {
      const latest = await service.latest();
      this.checkedAt = Date.now();
      if (account !== this.account || this.kept) return this.view;
      this.show(latest ? { state: "available", updatedAt: latest.updatedAt } : { state: "off" });
    } catch (err) {
      if (account !== this.account) return this.view;
      this.show({ state: "unavailable", message: err instanceof ApiError && (err.kind === "network" || err.kind === "timeout") ? msg("Can't reach OneProfile to check your backup. It's checked again in a while.") : problemOf(err) });
      this.arm(this.timings.retryMs);
    }
    return this.view;
  }

  /** The profiles changed here: they are backed up once they stay unchanged a little (QUIET), and never later than MAX_WAIT after this first change. */
  changed(): void {
    if (!this.kept || this.applying) return;
    const now = Date.now();
    this.firstChange ??= now;
    this.arm(Math.max(0, Math.min(now + this.timings.quietMs, this.firstChange + this.timings.maxWaitMs) - now));
  }

  /** The window was focused: the other computers' changes are asked for, where they weren't lately. */
  focused(): void {
    if (Date.now() - this.checkedAt >= this.timings.focusMs) void this.refresh();
  }

  /** The editor closed, or the runs ended: a sync that waited for them runs. */
  free(): void {
    if (!this.waiting) return;
    this.waiting = false;
    void this.sync();
  }

  /** Syncs now, or once the sync going on ends. */
  sync(): Promise<void> {
    if (!this.kept) return Promise.resolve();
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      try {
        do {
          this.again = false;
          await this.cycle();
        } while (this.again && this.kept);
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  /** Waits for the sync going on, so a user's step never runs inside one. */
  private async settled(): Promise<void> {
    while (this.running) await this.running.catch(() => undefined);
  }

  private async cycle(): Promise<void> {
    const service = this.deps.service();
    const account = this.account;
    if (!service || !account || !this.kept) return;
    try {
      for (let attempt = 0; attempt < 5; attempt++) {
        const outcome = await this.round(service, account);
        if (account !== this.account || !this.kept) return;
        if (outcome === "done") {
          this.show(this.onView(null));
          this.startChecking();
          return;
        }
        if (outcome === "waiting") {
          this.waiting = true;
          this.arm(this.timings.retryMs);
          this.show(this.onView(null));
          return;
        }
        if (outcome === "stopped") return;
      }
      throw new Error("raced");
    } catch (err) {
      if (account !== this.account || !this.kept) return;
      this.log(`sync failed: ${err instanceof ApiError ? `${err.kind} ${err.status ?? ""} ${err.code ?? ""}` : err instanceof Error ? err.name : "error"}`);
      this.show(this.onView(problemOf(err)));
      this.arm(this.timings.retryMs);
    }
  }

  /**
   * One round of a sync: "done", "again" where another computer uploaded first or a profile changed
   * as it was applied, "waiting" where the editor or a run must end first, "stopped" where the
   * backup was deleted, or another one made, elsewhere.
   */
  private async round(service: BackupService, account: string): Promise<"done" | "again" | "waiting" | "stopped"> {
    const kept = this.kept!;
    const latest = await service.latest();
    this.checkedAt = Date.now();
    if (account !== this.account) return "stopped";
    if (!latest) {
      this.forget();
      this.deps.notice(msg("Your backup was deleted on another computer, so this computer doesn't back up any more. Turn backup on again to start a new one."), true);
      this.show({ state: "off" });
      this.log("deleted elsewhere");
      return "stopped";
    }
    let remote: Snapshot & { by?: string };
    if (latest.etag === kept.etag) remote = kept.base;
    else {
      try {
        remote = openBackup(await service.download(latest), this.keyOf(kept));
      } catch (err) {
        if (!(err instanceof BackupError) || (err.code !== "other-backup" && err.code !== "wrong-passphrase")) throw err;
        this.stopTimers();
        this.show({ state: "locked", message: err.message });
        this.log(`locked: ${err.code}`);
        return "stopped";
      }
    }
    const local: Snapshot = { profiles: syncedProfiles().map(held), conflicts: kept.conflicts };
    const plan = planSync(kept.base, local, remote, remote.by || "another computer", this.now().toISOString());
    if (plan.steps.length) {
      if (this.blocked(plan)) return "waiting";
      this.show(this.onView(null, true));
      try {
        await this.writing(() => this.apply(plan, kept.base, remote));
      } catch (err) {
        if (err instanceof Raced) return "again";
        throw err;
      }
      for (const notice of plan.notices) this.deps.notice(notice);
      this.log(`applied ${plan.steps.map((s) => s.kind).join(" ")}`);
    }
    const ids = new Set(syncedProfiles().map((p) => p.id));
    const after: Snapshot = { profiles: syncedProfiles().map(held), conflicts: plan.conflicts.filter((c) => ids.has(c.kept) && ids.has(c.copy)) };
    let etag = latest.etag;
    if (!sameSnapshot(after, remote)) {
      this.show(this.onView(null, true));
      const payload: BackupPayload = { ...after, savedAt: this.now().toISOString(), appVersion: this.deps.appVersion, by: await this.deps.computer() };
      try {
        etag = (await service.upload(sealBackup(payload, this.keyOf(kept)), latest.etag)).etag;
      } catch (err) {
        if (err instanceof UploadConflict) return "again";
        throw err;
      }
      this.log(`uploaded ${after.profiles.length} profiles`);
    }
    if (account !== this.account || this.kept !== kept) return "stopped";
    this.kept = { ...kept, etag, base: after, conflicts: after.conflicts, syncedAt: this.now().toISOString() };
    this.save();
    return "done";
  }

  /** Runs `work`, which writes the profiles for the sync or a restore: none of it is a change to back up again. */
  private async writing<T>(work: () => Promise<T>): Promise<T> {
    this.applying = true;
    try {
      return await work();
    } finally {
      this.applying = false;
    }
  }

  /** Whether `plan` changes the profile in use while it can't be: its editor open (any change of it), or a site running (its removal). */
  private blocked(plan: SyncPlan): boolean {
    const busy = this.deps.busy();
    if (!busy.editing && !busy.running) return false;
    const inUse = profileId();
    const here = new Map(syncedProfiles().map((p) => [p.id, p.localId]));
    return plan.steps.some((step) => {
      const id = step.kind === "add" ? null : step.kind === "copy" ? step.of : step.id;
      if (!id || here.get(id) !== inUse) return false;
      return busy.editing || step.kind === "remove";
    });
  }

  /** Applies `plan`'s steps, each merging again from what is saved now, so nothing written meanwhile is lost; throws Raced where that merge conflicts. */
  private async apply(plan: SyncPlan, base: Snapshot, remote: Snapshot): Promise<void> {
    const here = new Map(syncedProfiles().map((p) => [p.id, p.localId]));
    const was = new Map(base.profiles.map((p) => [p.id, p]));
    const there = new Map(remote.profiles.map((p) => [p.id, p]));
    const inUse = profileId();
    let reload = false;
    // The merges first, as one may find a change made meanwhile (Raced) before anything is added or removed.
    const order = { update: 0, add: 1, copy: 2, remove: 3 };
    for (const step of [...plan.steps].sort((a, b) => order[a.kind] - order[b.kind])) {
      if (step.kind === "add") {
        addSynced(step.profile.id, step.profile);
      } else if (step.kind === "update") {
        const localId = here.get(step.id)!;
        updateSynced(localId, (now) => {
          const merged = mergeContent(was.get(step.id), { ...now, id: step.id }, there.get(step.id)!);
          if (merged === "conflict") throw new Raced();
          return sameProfile(now, merged) ? null : merged;
        });
        if (localId === inUse) reload = true;
      } else if (step.kind === "copy") {
        addSynced(step.profile.id, step.profile);
        const localId = here.get(step.of)!;
        // This computer's keeps its values and name; the other's outcomes are merged into it.
        updateSynced(localId, (now) => {
          const email = typeof now.profile?.email === "string" ? now.profile.email : null;
          const ledger = mergeLedgers(was.get(step.of)?.ledger, now.ledger, there.get(step.of)!.ledger, email);
          return canonical(ledger) === canonical(now.ledger) ? null : { ...now, ledger };
        });
        if (localId === inUse) reload = true;
      } else {
        const localId = here.get(step.id)!;
        if (localId === inUse) reload = true;
        await this.deps.remove(localId);
      }
    }
    this.deps.synced(profilesView(), reload);
  }

  /** Turns backup on: a new backup locked with `passphrase`, this computer's profiles uploaded as its first version. */
  async turnOn(passphrase: string, again: string): Promise<BackupView> {
    const problem = passphraseProblem(passphrase, again);
    if (problem) throw new Error(problem);
    await this.settled();
    const { account, service } = this.ready();
    if (this.kept) throw new Error(msg("Backup is on already."));
    if (await service.latest()) {
      await this.refresh();
      throw new Error(msg("Your account has a backup already, made on another computer. Restore it here with its passphrase, or delete it to start a new one."));
    }
    const key = await newBackupKey(passphrase);
    const first: Snapshot = { profiles: syncedProfiles().map(held), conflicts: [] };
    const payload: BackupPayload = { ...first, savedAt: this.now().toISOString(), appVersion: this.deps.appVersion, by: await this.deps.computer() };
    let etag: string;
    try {
      etag = (await service.upload(sealBackup(payload, key), null)).etag;
    } catch (err) {
      if (!(err instanceof UploadConflict)) throw new Error(problemOf(err), { cause: err });
      await this.refresh();
      throw new Error(msg("Backup was just turned on from another computer. Restore it here with the passphrase chosen there."), { cause: err });
    }
    if (account !== this.account) throw new Error(msg("Sign in to your OneProfile account to back up your profiles."));
    this.kept = { version: 1, backupId: key.backupId, kdf: key.kdf, key: key.key.toString("base64"), etag, syncedAt: this.now().toISOString(), base: first, conflicts: [] };
    this.save();
    this.startChecking();
    this.log(`turned on with ${first.profiles.length} profiles`);
    this.show(this.onView(null));
    return this.view;
  }

  private ready(): { account: string; service: BackupService } {
    const service = this.deps.service();
    if (!service) throw new Error(msg("This build of OneProfile has no backend to back up to."));
    if (!this.account) throw new Error(msg("Sign in to your OneProfile account to back up your profiles."));
    return { account: this.account, service };
  }

  /** The import's matching for `payload`: a profile here by its sync id, or else its name; in sync where it holds the same. */
  private matching(): ImportMatch {
    const content = new Map(syncedProfiles().map((p) => [p.localId, p]));
    const sameName = (a: string, b: string) => a.replace(/\s+/g, " ").trim().toLowerCase() === b.replace(/\s+/g, " ").trim().toLowerCase();
    return {
      match: (moved, kept: readonly ProfileHere[]) => kept.find((p) => p.syncId === (moved as SyncedProfile).id) ?? kept.find((p) => sameName(p.name, moved.name)),
      inSync: (moved, here) => sameProfile(moved, content.get(here.id)),
    };
  }

  /** Opens the account's backup with `passphrase`, to restore it here and sync with it: its profiles beside this computer's. */
  async unlock(passphrase: string): Promise<MoveImportPreview> {
    if (!passphrase) throw new Error(msg("Type your backup's passphrase."));
    await this.settled();
    const { account, service } = this.ready();
    const latest = await service.latest().catch((err: unknown) => {
      throw new Error(problemOf(err), { cause: err });
    });
    if (!latest) {
      await this.refresh();
      throw new Error(msg("Your account has no backup to restore."));
    }
    const bytes = await service.download(latest);
    const key = await keyFor(bytes, passphrase);
    const payload = openBackup(bytes, key);
    const limit = await this.deps.limit();
    if (account !== this.account) throw new Error(msg("Sign in to your OneProfile account to restore your backup."));
    const matching = this.matching();
    this.opened = { kind: "restore", account, payload, key, etag: latest.etag, limit, matching };
    return previewImport(payload.by, movePayload(payload), profilesHere(), limit, matching);
  }

  /** The restore opened, if it is still the signed-in account's. */
  private openedNow(kind: Opened["kind"]): Opened {
    if (this.opened && this.opened.account !== this.account) this.opened = null;
    if (!this.opened || this.opened.kind !== kind) throw new Error(kind === "restore" ? msg("Type your backup's passphrase first.") : msg("Choose the backup to restore first."));
    return this.opened;
  }

  /** Imports `opened`'s profiles as `choices` says, as a move file's import does: what was added and replaced, by name. */
  private async importOpened(opened: Opened, choices: MoveImportChoice[], syncIds: boolean): Promise<MoveImported> {
    this.deps.canChangeProfile();
    const payload = movePayload(opened.payload);
    const plan = planImport(payload, profilesHere(), choices, opened.limit, opened.matching);
    const before = profileId();
    const names = new Map(profilesView().profiles.map((p) => [p.id, p.name]));
    const id = (from: unknown) => (syncIds ? { syncId: (from as SyncedProfile).id } : {});
    const cleared = importProfiles(
      plan.add.map(({ name, from }) => ({ name, content: from, ...id(from) })),
      plan.replace.map(({ id: local, from }) => ({ id: local, content: from, ...id(from) })),
      plan.remove,
    );
    for (const { id: local } of plan.replace) readWelcomeAgain(profileStore(local).dir, this.deps.vault);
    if (profileId() !== before || plan.replace.some((r) => r.id === before)) this.deps.profileChanged();
    await this.deps.clearStorage(cleared);
    const view = profilesView();
    return { ...view, added: view.profiles.filter((p) => !names.has(p.id)).map((p) => p.name), replaced: plan.replace.map((r) => names.get(r.id)!) };
  }

  /** Restores the opened backup's profiles here as chosen (each one, kept beside this computer's or in its place), and syncs with it from now on. */
  async restore(choices: MoveImportChoice[]): Promise<MoveImported> {
    if (!Array.isArray(choices) || choices.some((c) => c !== "add" && c !== "replace")) throw new Error("Bad restore request");
    await this.settled();
    const opened = this.openedNow("restore");
    const result = await this.writing(() => this.importOpened(opened, choices, true));
    const { payload, key, etag } = opened;
    this.opened = null;
    const base: Snapshot = { profiles: payload.profiles, conflicts: payload.conflicts };
    this.kept = { version: 1, backupId: key.backupId, kdf: key.kdf, key: key.key.toString("base64"), etag, syncedAt: null, base, conflicts: payload.conflicts };
    this.save();
    this.log(`restored ${payload.profiles.length} profiles`);
    // This computer's own profiles (and any kept beside the backup's) go up now.
    await this.sync();
    return result;
  }

  /** The backup's versions kept, newest first. */
  async versions(): Promise<BackupVersionView[]> {
    const { service } = this.ready();
    if (!this.kept) throw new Error(msg("Turn backup on first."));
    try {
      return (await service.versions()).map(({ versionId, updatedAt, size, latest }) => ({ versionId, updatedAt, size, latest }));
    } catch (err) {
      throw new Error(problemOf(err), { cause: err });
    }
  }

  /** Opens version `versionId` of the backup with this computer's key: its profiles beside this computer's, each to bring back or not. */
  async openVersion(versionId: unknown): Promise<MoveImportPreview> {
    if (typeof versionId !== "string" || !versionId) throw new Error("Bad restore request");
    await this.settled();
    const { account, service } = this.ready();
    const kept = this.kept;
    if (!kept) throw new Error(msg("Turn backup on first."));
    const linked = await service.version(versionId).catch((err: unknown) => {
      throw new Error(err instanceof ApiError && err.code === "backup_version_not_found" ? msg("That backup isn't kept any more.") : problemOf(err), { cause: err });
    });
    let payload: BackupPayload;
    try {
      payload = openBackup(await service.download(linked), this.keyOf(kept));
    } catch (err) {
      if (err instanceof BackupError && (err.code === "other-backup" || err.code === "wrong-passphrase")) throw new Error(msg("That backup was made before the backup's passphrase changed, so it can't be opened here."), { cause: err });
      throw err;
    }
    const limit = await this.deps.limit();
    if (account !== this.account) throw new Error(msg("Sign in to your OneProfile account to restore your backup."));
    const matching = this.matching();
    this.opened = { kind: "version", account, payload, key: this.keyOf(kept), etag: linked.etag, limit, matching };
    return previewImport(payload.by, movePayload(payload), profilesHere(), limit, matching);
  }

  /** Brings back the opened version's profiles as chosen: each added as a profile of its own, or put in place of this computer's; the next sync backs them up. */
  async restoreVersion(choices: MoveImportChoice[]): Promise<MoveImported> {
    if (!Array.isArray(choices) || choices.some((c) => c !== "skip" && c !== "add" && c !== "replace")) throw new Error("Bad restore request");
    await this.settled();
    const opened = this.openedNow("version");
    const result = await this.importOpened(opened, choices, false);
    this.opened = null;
    this.changed();
    return result;
  }

  /** Forgets the backup or version opened. */
  cancel(): void {
    this.opened = null;
  }

  /** This computer stops syncing: the backup stays, for the account's other computers, and can be restored here again. */
  async stop(): Promise<BackupView> {
    await this.settled();
    this.forget();
    this.log("stopped on this computer");
    return this.refresh();
  }

  /** Deletes the backup, every version, from the backend: every computer stops syncing with it. */
  async delete(): Promise<BackupView> {
    await this.settled();
    const { service } = this.ready();
    try {
      await service.remove();
    } catch (err) {
      throw new Error(problemOf(err), { cause: err });
    }
    this.forget();
    this.log("deleted");
    this.show({ state: "off" });
    return this.view;
  }

  /**
   * Chooses of the conflict whose copy is profile `copyId` here: "kept", this computer's (the copy
   * is deleted); "copy", the other's (this computer's takes the copy's details and outcomes, merged
   * with its own, and the copy is deleted); "both", the two kept as profiles of their own.
   */
  async resolve(copyId: unknown, choice: BackupChoice): Promise<ProfilesView> {
    if (typeof copyId !== "string" || !["kept", "copy", "both"].includes(choice)) throw new Error("Bad conflict request");
    await this.settled();
    const kept = this.kept;
    if (!kept) throw new Error(msg("Turn backup on first."));
    const here = syncedProfiles();
    const copy = here.find((p) => p.localId === copyId);
    const conflict = copy && kept.conflicts.find((c) => c.copy === copy.id);
    const mine = conflict && here.find((p) => p.id === conflict.kept);
    if (!copy || !conflict || !mine) throw new Error(msg("That conflict was chosen already."));
    if (choice === "copy") {
      updateSynced(mine.localId, (now) => {
        const email = typeof copy.profile?.email === "string" ? copy.profile.email : null;
        return { name: now.name, profile: copy.profile, ledger: mergeLedgers(null, now.ledger, copy.ledger, email) };
      });
      if (mine.localId === profileId()) this.deps.synced(profilesView(), true);
    }
    if (choice !== "both") await this.deps.remove(copy.localId);
    this.kept = { ...this.kept!, conflicts: this.kept!.conflicts.filter((c) => c !== conflict) };
    this.save();
    this.show(this.onView(null));
    this.changed();
    return profilesView();
  }

  /** Signed out: nothing of the account's backup stays in memory. */
  close(): void {
    this.open(null);
  }

  /** The account `account` was deleted (DELETE /account, its backup with it): what this computer kept of its sync goes too. */
  forgetAccount(account: string): void {
    if (this.account === account) this.close();
    rmSync(this.file(account), { force: true });
  }
}
