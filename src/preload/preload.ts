import { contextBridge, ipcRenderer } from "electron";
import type { Api, GmailStatus, RunStatus, YoloRun } from "../shared/types";

const api: Api = {
  getProfile: () => ipcRenderer.invoke("profile:get"),
  saveProfile: (input) => ipcRenderer.invoke("profile:save", input),
  listSites: () => ipcRenderer.invoke("sites:list"),
  runSite: (siteId) => ipcRenderer.invoke("sites:run", siteId),
  currentRun: () => ipcRenderer.invoke("run:current"),
  resume: () => ipcRenderer.send("run:resume"),
  cancel: () => ipcRenderer.send("run:cancel"),
  onStatus: (callback) => {
    ipcRenderer.on("run:status", (_event, status: RunStatus) => callback(status));
  },
  planYolo: (kind) => ipcRenderer.invoke("yolo:plan", kind),
  startYolo: (kind, count) => ipcRenderer.invoke("yolo:start", kind, count),
  stopYolo: () => ipcRenderer.send("yolo:stop"),
  lastYoloRuns: () => ipcRenderer.invoke("yolo:last"),
  onYolo: (callback) => {
    ipcRenderer.on("yolo:status", (_event, run: YoloRun) => callback(run));
  },
  getGmail: () => ipcRenderer.invoke("gmail:get"),
  saveGmailClient: (clientId, clientSecret) => ipcRenderer.invoke("gmail:save-client", clientId, clientSecret),
  connectGmail: () => ipcRenderer.invoke("gmail:connect"),
  cancelGmailConnect: () => ipcRenderer.send("gmail:cancel-connect"),
  disconnectGmail: () => ipcRenderer.invoke("gmail:disconnect"),
  onGmail: (callback) => {
    ipcRenderer.on("gmail:status", (_event, status: GmailStatus) => callback(status));
  },
  getTheme: () => ipcRenderer.invoke("theme:get"),
  setTheme: (theme) => ipcRenderer.invoke("theme:set", theme),
};

contextBridge.exposeInMainWorld("api", api);
