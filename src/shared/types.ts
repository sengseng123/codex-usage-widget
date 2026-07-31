export type UsageStatus = "live" | "waiting" | "stale" | "error";

export interface UsageWindow {
  id: "primary" | "secondary";
  usedPercent: number;
  remainingPercent: number;
  windowMinutes: number;
  resetsAt: number;
}

export interface CreditState {
  hasCredits: boolean;
  unlimited: boolean;
  balance: string;
}

export interface TokenStats {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  reasoningOutputTokens: number;
  totalTokens: number;
  modelContextWindow: number | null;
}

export type WorkState =
  | "idle"
  | "working"
  | "thinking"
  | "tool"
  | "waiting"
  | "done";

export interface WorkStatus {
  state: WorkState;
  active: boolean;
  updatedAt: string;
  sessionId: string | null;
}

export interface UsageSnapshot {
  status: UsageStatus;
  windows: UsageWindow[];
  credits: CreditState | null;
  tokens: TokenStats | null;
  updatedAt: string | null;
  sourceFile: string | null;
  sessionId: string | null;
  work: WorkStatus | null;
  message: string | null;
}

export interface WidgetSettings {
  alwaysOnTop: boolean;
  startAtLogin: boolean;
  expanded: boolean;
  themeColor: string;
  surfaceOpacity: number;
  position: { x: number; y: number } | null;
  notifiedThresholds: Record<string, true>;
}

export interface WidgetApi {
  getSnapshot(): Promise<UsageSnapshot>;
  onSnapshot(callback: (snapshot: UsageSnapshot) => void): () => void;
  getSettings(): Promise<WidgetSettings>;
  updateSettings(patch: Partial<Pick<WidgetSettings, "alwaysOnTop" | "startAtLogin" | "expanded" | "themeColor" | "surfaceOpacity">>): Promise<WidgetSettings>;
  setExpanded(expanded: boolean): Promise<void>;
  setAlwaysOnTop(alwaysOnTop: boolean): Promise<void>;
  hide(): Promise<void>;
  refresh(): Promise<UsageSnapshot>;
  openDashboard(): Promise<void>;
}
