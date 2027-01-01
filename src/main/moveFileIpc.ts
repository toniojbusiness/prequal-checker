import { t, msg } from "../shared/i18n";
import { app, dialog, ipcMain, session, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { passphraseProblem } from "../shared/passphrase";
import type { MoveFileChosen, MoveImportChoice, MoveImported, MoveImportPreview, ProfileLimit } from "../shared/types";
import { writeAtomic } from "./files";
import { MOVE_FILE_EXTENSION, MOVE_FILE_MAX_BYTES, MoveFileError, openMoveFile, planImport, previewImport, readMoveHeader, sealMoveFile, type MovePayload } from "./moveFile";
import { importProfiles, profileId, profilesAccount, profilesContent, profilesHere, profilesView, profileStore, profileVault } from "./profiles";
import { readWelcomeAgain } from "./welcomeOffers";

/**
 * The sidebar's Export and Import of the move file (moveFile.ts, docs/moving-computers.md): the
 * main process picks the file in the system's own dialogs, reads and writes it, and holds the
 * passphrase only while it locks or opens the file. A file opened for import is kept here, for
 * its preview's choices, until it is imported, cancelled, or the account signs out.
 */

export interface MoveFileDeps {
  fromApp(event: IpcMainInvokeEvent): void;
  window(): BrowserWindow;
  /** Throws why the profile in use can't change now (a site is running). */
  canChangeProfile(): void;
  /** The profile in use changed or its values were replaced: the panel is made again for it. */
  profileChanged(): void;
  /** How many profiles the plan covers: GET /me asked again, or offline, as last known (AccessGate.profileLimit). */
  limit(): Promise<ProfileLimit>;
}

/** The file chosen to import, for the account that chose it, and once opened what it holds and the plan's limit then. */
let chosen: { account: string; file: string; bytes: Buffer; opened?: { payload: MovePayload; limit: ProfileLimit } } | null = null;

/** Where the dialogs are answered from: the system's, or a --snapshot's own file. */
let choose = {
  save: async (win: BrowserWindow, defaultPath: string) => {
    const answer = await dialog.showSaveDialog(win, { title: t("Export your profiles"), defaultPath, buttonLabel: t("Export"), filters: [{ name: "OneProfile move file", extensions: [MOVE_FILE_EXTENSION] }] });
    return answer.canceled || !answer.filePath ? null : answer.filePath;
  },
  open: async (win: BrowserWindow) => {
    const answer = await dialog.showOpenDialog(win, { title: t("Import profiles"), buttonLabel: t("Choose"), properties: ["openFile"], filters: [{ name: "OneProfile move file", extensions: [MOVE_FILE_EXTENSION] }] });
    return answer.canceled ? null : (answer.filePaths[0] ?? null);
  },
};

/** For --snapshot: the dialogs answered with `file`, so its screens show without a dialog over them. */
export function answerMoveDialogs(file: string): void {
  choose = { save: async () => file, open: async () => file };
}

/** Forgets the file chosen or opened: signed out, nothing of it stays in memory. */
export function forgetMoveFile(): void {
  chosen = null;
}

/** The file chosen, if it is still the signed-in account's: another account's is forgotten. */
function chosenNow(): NonNullable<typeof chosen> {
  if (chosen && chosen.account !== profilesAccount()) chosen = null;
  if (!chosen) throw new Error(msg("Choose the move file to import first."));
  return chosen;
}

/** Saves the account's profiles in a move file locked with `passphrase`, where the user picks. */
async function exportProfiles(deps: MoveFileDeps, passphrase: string, again: string): Promise<{ file: string; count: number } | null> {
  const problem = passphraseProblem(passphrase, again);
  if (problem) throw new Error(problem);
  const profiles = profilesContent();
  const day = new Date().toISOString().slice(0, 10);
  const picked = await choose.save(deps.window(), path.join(app.getPath("documents"), `OneProfile profiles ${day}.${MOVE_FILE_EXTENSION}`));
  if (!picked) return null;
  const file = path.extname(picked) ? picked : `${picked}.${MOVE_FILE_EXTENSION}`;
  const bytes = await sealMoveFile({ exportedAt: new Date().toISOString(), appVersion: app.getVersion(), profiles }, passphrase);
  try {
    writeAtomic(file, bytes);
  } catch (err) {
    throw new Error(msg("The move file couldn't be saved in {folder} ({problem}). Choose another folder.", { folder: path.dirname(file), problem: (err as NodeJS.ErrnoException).code ?? String(err) }), { cause: err });
  }
  return { file: path.basename(file), count: profiles.length };
}

/** Picks a move file and checks it is one this app can open; nothing of what it holds is read yet. */
async function chooseFile(deps: MoveFileDeps): Promise<MoveFileChosen | null> {
  const account = profilesAccount();
  if (!account) throw new Error(msg("Sign in to import profiles."));
  chosen = null;
  const file = await choose.open(deps.window());
  if (!file) return null;
  let bytes: Buffer;
  try {
    if (statSync(file).size > MOVE_FILE_MAX_BYTES) throw new MoveFileError("not-a-move-file", msg("That file is far too big to be a OneProfile move file. Nothing was imported."));
    bytes = readFileSync(file);
  } catch (err) {
    if (err instanceof MoveFileError) throw err;
    throw new Error(msg("That file couldn't be read ({problem}). Nothing was imported.", { problem: (err as NodeJS.ErrnoException).code ?? String(err) }), { cause: err });
  }
  readMoveHeader(bytes);
  chosen = { account, file: path.basename(file), bytes };
  return { file: chosen.file };
}

/** Opens the chosen file with `passphrase`, and says what importing it would add. */
async function unlock(deps: MoveFileDeps, passphrase: string): Promise<MoveImportPreview> {
  const now = chosenNow();
  if (!passphrase) throw new Error(msg("Type the passphrase the file was exported with."));
  const payload = await openMoveFile(now.bytes, passphrase);
  const limit = await deps.limit();
  // Signed out or chosen again meanwhile: that answer is the one that counts.
  if (chosen !== now) throw new Error(msg("Choose the move file to import first."));
  now.opened = { payload, limit };
  return previewImport(now.file, payload, profilesHere(), limit);
}

/** Imports the opened file's profiles as `choices` says, and forgets the file. */
async function importOpened(deps: MoveFileDeps, choices: MoveImportChoice[]): Promise<MoveImported> {
  const now = chosenNow();
  if (!now.opened) throw new Error(msg("Type the file's passphrase first."));
  deps.canChangeProfile();
  const { payload, limit } = now.opened;
  const plan = planImport(payload, profilesHere(), choices, limit);
  const before = profileId();
  const names = new Map(profilesView().profiles.map((p) => [p.id, p.name]));
  const cleared = importProfiles(plan.add.map(({ name, from }) => ({ name, content: from })), plan.replace.map(({ id, from }) => ({ id, content: from })), plan.remove);
  for (const { id } of plan.replace) readWelcomeAgain(profileStore(id).dir, profileVault());
  chosen = null;
  if (profileId() !== before || plan.replace.some((r) => r.id === before)) deps.profileChanged();
  for (const partition of cleared) {
    const storage = session.fromPartition(partition);
    await storage.clearStorageData();
    await storage.clearCache();
  }
  const view = profilesView();
  const added = view.profiles.filter((p) => !names.has(p.id)).map((p) => p.name);
  return { ...view, added, replaced: plan.replace.map((r) => names.get(r.id)!) };
}

export function registerMoveFileIpc(deps: MoveFileDeps): void {
  ipcMain.handle("move:export", (event, passphrase: unknown, again: unknown) => {
    deps.fromApp(event);
    if (typeof passphrase !== "string" || typeof again !== "string") throw new Error("Bad export request");
    return exportProfiles(deps, passphrase, again);
  });
  ipcMain.handle("move:choose", (event) => {
    deps.fromApp(event);
    return chooseFile(deps);
  });
  ipcMain.handle("move:unlock", (event, passphrase: unknown) => {
    deps.fromApp(event);
    if (typeof passphrase !== "string") throw new Error("Bad import request");
    return unlock(deps, passphrase);
  });
  ipcMain.handle("move:import", (event, choices: unknown) => {
    deps.fromApp(event);
    if (!Array.isArray(choices)) throw new Error("Bad import request");
    return importOpened(deps, choices as MoveImportChoice[]);
  });
  ipcMain.handle("move:cancel", (event) => {
    deps.fromApp(event);
    chosen = null;
  });
}
