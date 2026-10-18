import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import type { BackupChoice, MoveImportChoice } from "../shared/types";
import type { BackupSync } from "./backupSync";

/**
 * The profile card's backup (backupSync.ts, docs/moving-computers.md "Backup"): turning it on with a
 * passphrase, restoring it on this computer, Back up now, an earlier backup restored, the conflicts
 * chosen, and stopping or deleting it. The main process holds the passphrase only while it makes
 * the key; the sidebar never holds the key or the backup.
 */
export function registerBackupIpc(fromApp: (event: IpcMainInvokeEvent | IpcMainEvent) => void, backup: () => BackupSync, editing: (open: boolean) => void): void {
  const handle = (channel: string, work: (...args: unknown[]) => unknown) =>
    ipcMain.handle(channel, (event, ...args: unknown[]) => {
      fromApp(event);
      return work(...args);
    });
  const text = (value: unknown) => {
    if (typeof value !== "string") throw new Error("Bad backup request");
    return value;
  };
  handle("backup:get", () => backup().current());
  handle("backup:turn-on", (passphrase, again) => backup().turnOn(text(passphrase), text(again)));
  handle("backup:unlock", (passphrase) => backup().unlock(text(passphrase)));
  handle("backup:restore", (choices) => backup().restore(choices as MoveImportChoice[]));
  handle("backup:now", async () => {
    await backup().refresh();
    return backup().current();
  });
  handle("backup:versions", () => backup().versions());
  handle("backup:open-version", (versionId) => backup().openVersion(versionId));
  handle("backup:restore-version", (choices) => backup().restoreVersion(choices as MoveImportChoice[]));
  handle("backup:cancel", () => backup().cancel());
  handle("backup:stop", () => backup().stop());
  handle("backup:delete", () => backup().delete());
  handle("backup:resolve", (copyId, choice) => backup().resolve(copyId, choice as BackupChoice));
  ipcMain.on("backup:editing", (event, open: unknown) => {
    try {
      fromApp(event);
    } catch {
      return;
    }
    editing(open === true);
  });
}
