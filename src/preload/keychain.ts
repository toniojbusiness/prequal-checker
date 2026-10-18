import { contextBridge, ipcRenderer } from "electron";
import type { KeychainApi, KeychainView } from "../shared/types";

/** The Keychain screen's page (src/renderer/keychain.ts): what it may ask of the main process, and nothing else. */
const keychain: KeychainApi = {
  view: () => ipcRenderer.invoke("keychain:view"),
  onView: (callback) => {
    ipcRenderer.on("keychain:view", (_event, view: KeychainView) => callback(view));
  },
  ask: () => ipcRenderer.invoke("keychain:ask"),
  openKeychainAccess: () => ipcRenderer.invoke("keychain:open-access"),
};

contextBridge.exposeInMainWorld("keychain", keychain);
