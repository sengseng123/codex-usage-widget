import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  screen,
  shell,
  Tray
} from "electron";
import { existsSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { collectNewAlerts, pruneNotifications } from "./alert-tracker.js";
import { SettingsStore, settingsPath } from "./settings-store.js";
import { UsageMonitor } from "./usage-monitor.js";
import type { UsageSnapshot, WidgetSettings } from "../shared/types.js";

const DASHBOARD_URL = "https://chatgpt.com/codex/settings/usage";
const COLLAPSED_HEIGHT = 188;
const EXPANDED_HEIGHT = 356;

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let moveTimer: NodeJS.Timeout | null = null;
let store: SettingsStore;
let monitor: UsageMonitor;

function sessionsRoot(): string {
  const codexHome = process.env.CODEX_HOME?.trim();
  return path.join(codexHome || path.join(os.homedir(), ".codex"), "sessions");
}

function currentSettings(): WidgetSettings {
  return store.get();
}

function defaultPosition(width: number, height: number): { x: number; y: number } {
  const area = screen.getPrimaryDisplay().workArea;
  return {
    x: area.x + area.width - width - 24,
    y: area.y + area.height - height - 24
  };
}

function applyLoginSetting(enabled: boolean): void {
  const executable = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
  app.setLoginItemSettings({
    openAtLogin: enabled,
    path: executable,
    args: process.defaultApp ? [app.getAppPath()] : []
  });
}

function createWindow(): BrowserWindow {
  const settings = currentSettings();
  const height = settings.expanded ? EXPANDED_HEIGHT : COLLAPSED_HEIGHT;
  const saved = settings.position;
  const position = saved ?? defaultPosition(320, height);
  const window = new BrowserWindow({
    width: 320,
    height,
    x: position.x,
    y: position.y,
    minWidth: 320,
    maxWidth: 320,
    minHeight: COLLAPSED_HEIGHT,
    maxHeight: EXPANDED_HEIGHT,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: settings.alwaysOnTop,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "../preload/preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  });

  void window.loadFile(path.join(__dirname, "../renderer/index.html"));
  window.once("ready-to-show", () => window.showInactive());
  window.on("close", (event) => {
    if (!quitting) {
      event.preventDefault();
      window.hide();
      rebuildTrayMenu();
    }
  });
  window.on("moved", () => {
    if (moveTimer) clearTimeout(moveTimer);
    moveTimer = setTimeout(() => {
      if (!window.isDestroyed()) {
        const [x, y] = window.getPosition();
        void store.update({ position: { x, y } });
      }
    }, 250);
  });
  return window;
}

function iconPath(): string {
  const icon = path.join(__dirname, "../assets/icon.png");
  return existsSync(icon) ? icon : path.join(app.getAppPath(), "dist/assets/icon.png");
}

function createTray(): Tray {
  const icon = nativeImage.createFromPath(iconPath()).resize({ width: 18, height: 18 });
  const nextTray = new Tray(icon);
  nextTray.setToolTip("Codex 用量");
  nextTray.on("click", () => toggleWindow());
  return nextTray;
}

function toggleWindow(): void {
  if (!mainWindow) return;
  if (mainWindow.isVisible()) {
    mainWindow.hide();
  } else {
    mainWindow.showInactive();
  }
  rebuildTrayMenu();
}

function rebuildTrayMenu(): void {
  if (!tray) return;
  const settings = currentSettings();
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: mainWindow?.isVisible() ? "隐藏小组件" : "显示小组件",
        click: toggleWindow
      },
      { type: "separator" },
      {
        label: "始终置顶",
        type: "checkbox",
        checked: settings.alwaysOnTop,
        click: (item) => void setAlwaysOnTop(item.checked)
      },
      {
        label: "开机启动",
        type: "checkbox",
        checked: settings.startAtLogin,
        click: (item) => void setStartAtLogin(item.checked)
      },
      {
        label: "立即刷新",
        click: () => void monitor.refresh()
      },
      {
        label: "打开官方用量面板",
        click: () => void shell.openExternal(DASHBOARD_URL)
      },
      { type: "separator" },
      {
        label: "退出",
        click: () => {
          quitting = true;
          app.quit();
        }
      }
    ])
  );
}

async function setAlwaysOnTop(enabled: boolean): Promise<void> {
  await store.update({ alwaysOnTop: enabled });
  mainWindow?.setAlwaysOnTop(enabled);
  mainWindow?.webContents.send("settings:changed", currentSettings());
  rebuildTrayMenu();
}

async function setStartAtLogin(enabled: boolean): Promise<void> {
  await store.update({ startAtLogin: enabled });
  applyLoginSetting(enabled);
  mainWindow?.webContents.send("settings:changed", currentSettings());
  rebuildTrayMenu();
}

async function setExpanded(expanded: boolean): Promise<void> {
  await store.update({ expanded });
  if (mainWindow) {
    const [width, oldHeight] = mainWindow.getSize();
    const [x, y] = mainWindow.getPosition();
    const nextHeight = expanded ? EXPANDED_HEIGHT : COLLAPSED_HEIGHT;
    mainWindow.setBounds(
      {
        x,
        y: y - (nextHeight - oldHeight),
        width,
        height: nextHeight
      },
      true
    );
  }
}

function windowLabel(minutes: number): string {
  if (minutes % 10080 === 0) return `${minutes / 10080} 周额度`;
  if (minutes % 1440 === 0) return `${minutes / 1440} 天额度`;
  if (minutes % 60 === 0) return `${minutes / 60} 小时额度`;
  return `${minutes} 分钟额度`;
}

async function handleAlerts(snapshot: UsageSnapshot): Promise<void> {
  const settings = currentSettings();
  const pruned = pruneNotifications(snapshot, settings.notifiedThresholds);
  const alerts = collectNewAlerts(snapshot, pruned);
  for (const alert of alerts) {
    pruned[alert.key] = true;
    if (Notification.isSupported()) {
      const notification = new Notification({
        title: alert.threshold === 90 ? "Codex 用量接近耗尽" : "Codex 用量提醒",
        body: `${windowLabel(alert.window.windowMinutes)}已使用 ${Math.round(alert.window.usedPercent)}%`
      });
      notification.on("click", () => {
        mainWindow?.show();
        mainWindow?.focus();
      });
      notification.show();
    }
  }
  if (
    alerts.length > 0 ||
    Object.keys(pruned).length !== Object.keys(settings.notifiedThresholds).length
  ) {
    await store.update({ notifiedThresholds: pruned });
  }
}

function registerIpc(): void {
  ipcMain.handle("usage:getSnapshot", () => monitor.getSnapshot());
  ipcMain.handle("usage:refresh", () => monitor.refresh());
  ipcMain.handle("settings:get", () => currentSettings());
  ipcMain.handle(
    "settings:update",
    async (
      _event,
      patch: Partial<Pick<WidgetSettings, "alwaysOnTop" | "startAtLogin" | "expanded" | "themeColor" | "surfaceOpacity">>
    ) => {
      if (typeof patch.alwaysOnTop === "boolean") await setAlwaysOnTop(patch.alwaysOnTop);
      if (typeof patch.startAtLogin === "boolean") await setStartAtLogin(patch.startAtLogin);
      if (typeof patch.expanded === "boolean") await setExpanded(patch.expanded);
      if (
        typeof patch.themeColor === "string" ||
        typeof patch.surfaceOpacity === "number"
      ) {
        await store.update({
          ...(typeof patch.themeColor === "string"
            ? { themeColor: patch.themeColor }
            : {}),
          ...(typeof patch.surfaceOpacity === "number"
            ? { surfaceOpacity: patch.surfaceOpacity }
            : {})
        });
        mainWindow?.webContents.send("settings:changed", currentSettings());
      }
      return currentSettings();
    }
  );
  ipcMain.handle("window:setExpanded", (_event, expanded: unknown) =>
    setExpanded(expanded === true)
  );
  ipcMain.handle("window:setAlwaysOnTop", (_event, enabled: unknown) =>
    setAlwaysOnTop(enabled === true)
  );
  ipcMain.handle("window:hide", () => mainWindow?.hide());
  ipcMain.handle("open:dashboard", () => shell.openExternal(DASHBOARD_URL));
}

async function bootstrap(): Promise<void> {
  store = new SettingsStore(settingsPath(app.getPath("userData")));
  await store.load();
  applyLoginSetting(currentSettings().startAtLogin);
  monitor = new UsageMonitor(sessionsRoot());

  mainWindow = createWindow();
  tray = createTray();
  rebuildTrayMenu();
  registerIpc();

  monitor.on("snapshot", (snapshot: UsageSnapshot) => {
    mainWindow?.webContents.send("usage:changed", snapshot);
    void handleAlerts(snapshot);
  });
  await monitor.start();
}

const hasLock = app.requestSingleInstanceLock();
if (!hasLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    mainWindow?.show();
    mainWindow?.focus();
  });
  app.whenReady().then(bootstrap).catch(() => app.quit());
  app.on("window-all-closed", () => {
    // The tray owns the application lifetime.
  });
  app.on("before-quit", () => {
    quitting = true;
    monitor?.stop();
  });
}
