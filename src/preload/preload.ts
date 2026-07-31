import { contextBridge, ipcRenderer } from "electron";
import type {
  UsageSnapshot,
  WidgetApi,
  WidgetSettings
} from "../shared/types.js";

const api: WidgetApi = {
  getSnapshot: () => ipcRenderer.invoke("usage:getSnapshot"),
  onSnapshot: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, snapshot: UsageSnapshot) =>
      callback(snapshot);
    ipcRenderer.on("usage:changed", listener);
    return () => ipcRenderer.removeListener("usage:changed", listener);
  },
  getSettings: () => ipcRenderer.invoke("settings:get"),
  updateSettings: (
    patch: Partial<Pick<WidgetSettings, "alwaysOnTop" | "startAtLogin" | "expanded" | "themeColor" | "surfaceOpacity">>
  ) => ipcRenderer.invoke("settings:update", patch),
  setExpanded: (expanded) => ipcRenderer.invoke("window:setExpanded", expanded),
  setAlwaysOnTop: (alwaysOnTop) =>
    ipcRenderer.invoke("window:setAlwaysOnTop", alwaysOnTop),
  hide: () => ipcRenderer.invoke("window:hide"),
  refresh: () => ipcRenderer.invoke("usage:refresh"),
  openDashboard: () => ipcRenderer.invoke("open:dashboard")
};

contextBridge.exposeInMainWorld("widgetApi", api);
