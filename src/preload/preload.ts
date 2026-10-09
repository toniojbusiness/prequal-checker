import { contextBridge, ipcRenderer } from "electron";
import type { Api, RunStatus, YoloRun } from "../shared/types";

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
  planYolo: (kind) => ipcRenderer.invoke("yolo:plan", kind),
  startYolo: (kind, count) => ipcRenderer.invoke("yolo:start", kind, count),
  stopYolo: () => ipcRenderer.send("yolo:stop"),
  lastYoloRuns: () => ipcRenderer.invoke("yolo:last"),
  onYolo: (callback) => {
    ipcRenderer.on("yolo:status", (_event, run: YoloRun) => callback(run));
  },
};

contextBridge.exposeInMainWorld("api", api);
