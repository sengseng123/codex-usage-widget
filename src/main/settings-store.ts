import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { WidgetSettings } from "../shared/types.js";

export const DEFAULT_SETTINGS: WidgetSettings = {
  alwaysOnTop: false,
  startAtLogin: true,
  expanded: false,
  themeColor: "#65E5C6",
  surfaceOpacity: 0.88,
  position: null,
  notifiedThresholds: {}
};

export function sanitizeSettings(value: unknown): WidgetSettings {
  if (typeof value !== "object" || value === null) return { ...DEFAULT_SETTINGS };
  const input = value as Partial<WidgetSettings>;
  const position =
    input.position &&
    Number.isFinite(input.position.x) &&
    Number.isFinite(input.position.y)
      ? { x: Math.round(input.position.x), y: Math.round(input.position.y) }
      : null;
  const themeColor =
    typeof input.themeColor === "string" && /^#[0-9a-f]{6}$/i.test(input.themeColor)
      ? input.themeColor.toUpperCase()
      : DEFAULT_SETTINGS.themeColor;
  const requestedOpacity =
    typeof input.surfaceOpacity === "number" && Number.isFinite(input.surfaceOpacity)
      ? input.surfaceOpacity
      : DEFAULT_SETTINGS.surfaceOpacity;

  return {
    alwaysOnTop: input.alwaysOnTop === true,
    startAtLogin: input.startAtLogin !== false,
    expanded: input.expanded === true,
    themeColor,
    surfaceOpacity: Math.min(1, Math.max(0.55, requestedOpacity)),
    position,
    notifiedThresholds:
      typeof input.notifiedThresholds === "object" && input.notifiedThresholds
        ? Object.fromEntries(
            Object.entries(input.notifiedThresholds).filter(([, enabled]) => enabled === true)
          ) as Record<string, true>
        : {}
  };
}

export class SettingsStore {
  private settings = { ...DEFAULT_SETTINGS };
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(private readonly filePath: string) {}

  async load(): Promise<WidgetSettings> {
    try {
      const data = await readFile(this.filePath, "utf8");
      this.settings = sanitizeSettings(JSON.parse(data));
    } catch {
      this.settings = { ...DEFAULT_SETTINGS };
    }
    return this.get();
  }

  get(): WidgetSettings {
    return structuredClone(this.settings);
  }

  async update(patch: Partial<WidgetSettings>): Promise<WidgetSettings> {
    this.settings = sanitizeSettings({ ...this.settings, ...patch });
    await this.save();
    return this.get();
  }

  private async save(): Promise<void> {
    const data = `${JSON.stringify(this.settings, null, 2)}\n`;
    this.writeQueue = this.writeQueue.then(async () => {
      const temporary = `${this.filePath}.tmp`;
      await writeFile(temporary, data, "utf8");
      await rename(temporary, this.filePath);
    });
    return this.writeQueue;
  }
}

export function settingsPath(userDataPath: string): string {
  return path.join(userDataPath, "settings.json");
}
