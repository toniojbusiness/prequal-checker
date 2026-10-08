import { contextBridge, ipcRenderer } from "electron";
import type { Api, RunStatus } from "../shared/types";

const api: Api = {
  getProfile: () => ipcRenderer.invoke("profile:get"),
  saveProfile: (input) => ipcRenderer.invoke("profile:save", input),
  listSites: () => ipcRenderer.invoke("sites:list"),
  runSite: (siteId) => ipcRenderer.invoke("sites:run", siteId),
  resume: () => ipcRenderer.send("run:resume"),
  cancel: () => ipcRenderer.send("run:cancel"),
  onStatus: (callback) => {
    ipcRenderer.on("run:status", (_event, status: RunStatus) => callback(status));
  },
};

contextBridge.exposeInMainWorld("api", api);
