type WorkState =
  | "idle"
  | "working"
  | "thinking"
  | "tool"
  | "waiting"
  | "done";

interface UsageWindow {
  id: "primary" | "secondary";
  usedPercent: number;
  remainingPercent: number;
  windowMinutes: number;
  resetsAt: number;
}

interface WorkStatus {
  state: WorkState;
  active: boolean;
  updatedAt: string;
  sessionId: string | null;
}

interface UsageSnapshot {
  status: "live" | "waiting" | "stale" | "error";
  windows: UsageWindow[];
  credits: { hasCredits: boolean; unlimited: boolean; balance: string } | null;
  tokens: {
    inputTokens: number;
    cachedInputTokens: number;
    outputTokens: number;
    reasoningOutputTokens: number;
    totalTokens: number;
    modelContextWindow: number | null;
  } | null;
  updatedAt: string | null;
  sourceFile: string | null;
  sessionId: string | null;
  work: WorkStatus | null;
  message: string | null;
}

interface WidgetSettings {
  alwaysOnTop: boolean;
  startAtLogin: boolean;
  expanded: boolean;
  themeColor: string;
  surfaceOpacity: number;
  position: { x: number; y: number } | null;
  notifiedThresholds: Record<string, true>;
}

const widget = document.querySelector<HTMLElement>("#widget")!;
const usageRing = document.querySelector<HTMLElement>("#usageRing")!;
const usedPercent = document.querySelector<HTMLElement>("#usedPercent")!;
const remainingPercent = document.querySelector<HTMLElement>("#remainingPercent")!;
const statusText = document.querySelector<HTMLElement>("#statusText")!;
const windowLabel = document.querySelector<HTMLElement>("#windowLabel")!;
const resetCountdown = document.querySelector<HTMLElement>("#resetCountdown")!;
const creditPill = document.querySelector<HTMLElement>("#creditPill")!;
const inputTokens = document.querySelector<HTMLElement>("#inputTokens")!;
const cachedTokens = document.querySelector<HTMLElement>("#cachedTokens")!;
const outputTokens = document.querySelector<HTMLElement>("#outputTokens")!;
const updatedAt = document.querySelector<HTMLElement>("#updatedAt")!;
const details = document.querySelector<HTMLElement>("#details")!;
const secondaryLimit = document.querySelector<HTMLElement>("#secondaryLimit")!;
const secondaryLabel = document.querySelector<HTMLElement>("#secondaryLabel")!;
const secondaryPercent = document.querySelector<HTMLElement>("#secondaryPercent")!;
const secondaryBar = document.querySelector<HTMLElement>("#secondaryBar")!;
const expandButton = document.querySelector<HTMLButtonElement>("#expandButton")!;
const pinButton = document.querySelector<HTMLButtonElement>("#pinButton")!;
const hideButton = document.querySelector<HTMLButtonElement>("#hideButton")!;
const dashboardButton = document.querySelector<HTMLButtonElement>("#dashboardButton")!;
const workPill = document.querySelector<HTMLElement>("#workPill")!;
const workStatus = document.querySelector<HTMLElement>("#workStatus")!;
const themeColor = document.querySelector<HTMLInputElement>("#themeColor")!;
const surfaceOpacity = document.querySelector<HTMLInputElement>("#surfaceOpacity")!;
const opacityValue = document.querySelector<HTMLOutputElement>("#opacityValue")!;

let snapshot: UsageSnapshot | null = null;
let settings: WidgetSettings | null = null;

function formatWindow(minutes: number): string {
  if (minutes % 10080 === 0) return `${minutes / 10080} 周额度`;
  if (minutes % 1440 === 0) return `${minutes / 1440} 天额度`;
  if (minutes % 60 === 0) return `${minutes / 60} 小时额度`;
  return `${minutes} 分钟额度`;
}

function formatTokens(value: number): string {
  return new Intl.NumberFormat("zh-CN", {
    notation: value >= 10_000 ? "compact" : "standard",
    maximumFractionDigits: value >= 10_000 ? 1 : 0
  }).format(value);
}

function formatCountdown(resetsAt: number): string {
  const remaining = Math.max(0, resetsAt * 1000 - Date.now());
  if (remaining === 0) return "等待重置";
  const totalMinutes = Math.floor(remaining / 60_000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days}天 ${hours}时后重置`;
  if (hours > 0) return `${hours}时 ${minutes}分后重置`;
  return `${Math.max(1, minutes)}分后重置`;
}

function mostConstrained(windows: UsageWindow[]): UsageWindow | null {
  return [...windows].sort((a, b) => b.usedPercent - a.usedPercent)[0] ?? null;
}

function statusLabel(value: UsageSnapshot): string {
  if (value.status === "error") return value.message || "用量读取失败";
  if (value.status === "waiting") return value.message || "等待 Codex 活动";
  if (!value.updatedAt) return "等待 Codex 活动";
  const ageMinutes = (Date.now() - Date.parse(value.updatedAt)) / 60_000;
  return ageMinutes > 10 ? "已同步 · 暂无新活动" : "已同步 · 本地实时";
}

function visibleWorkState(value: UsageSnapshot): WorkState {
  if (!value.work) return "idle";
  if (
    value.work.state === "done" &&
    Date.now() - Date.parse(value.work.updatedAt) > 3 * 60_000
  ) {
    return "idle";
  }
  return value.work.state;
}

function renderWorkStatus(value: UsageSnapshot): void {
  const state = visibleWorkState(value);
  const labels: Record<WorkState, string> = {
    idle: "空闲",
    working: "工作中",
    thinking: "思考中",
    tool: "执行工具",
    waiting: "等待确认",
    done: "已完成"
  };
  workPill.dataset.state = state;
  workStatus.textContent = labels[state];
}

function applySeverity(value: UsageSnapshot, primary: UsageWindow | null): void {
  widget.classList.remove("warning", "danger", "error", "waiting");
  if (value.status === "error") widget.classList.add("error");
  else if (value.status === "waiting") widget.classList.add("waiting");
  else if ((primary?.usedPercent ?? 0) >= 90) widget.classList.add("danger");
  else if ((primary?.usedPercent ?? 0) >= 75) widget.classList.add("warning");
}

function render(value: UsageSnapshot): void {
  snapshot = value;
  renderWorkStatus(value);
  const primary = mostConstrained(value.windows);
  const secondary = value.windows.find((window) => window !== primary) ?? null;
  applySeverity(value, primary);

  statusText.textContent = statusLabel(value);
  if (primary) {
    const used = Math.round(primary.usedPercent);
    usedPercent.textContent = `${used}%`;
    remainingPercent.textContent = `${Math.round(primary.remainingPercent)}%`;
    usageRing.style.setProperty("--progress", `${used * 3.6}deg`);
    windowLabel.textContent = formatWindow(primary.windowMinutes);
    resetCountdown.textContent = formatCountdown(primary.resetsAt);
  } else {
    usedPercent.textContent = "--";
    remainingPercent.textContent = "--";
    usageRing.style.setProperty("--progress", "0deg");
    windowLabel.textContent = "额度窗口";
    resetCountdown.textContent = "--";
  }

  if (!value.credits) {
    creditPill.textContent = "Credits 状态未知";
  } else if (value.credits.unlimited) {
    creditPill.textContent = "Credits 不限量";
  } else if (value.credits.hasCredits) {
    creditPill.textContent = `Credits ${value.credits.balance}`;
  } else {
    creditPill.textContent = "套餐额度 · 无附加 Credits";
  }

  inputTokens.textContent = value.tokens ? formatTokens(value.tokens.inputTokens) : "--";
  cachedTokens.textContent = value.tokens ? formatTokens(value.tokens.cachedInputTokens) : "--";
  outputTokens.textContent = value.tokens ? formatTokens(value.tokens.outputTokens) : "--";
  updatedAt.textContent = value.updatedAt
    ? `更新于 ${new Date(value.updatedAt).toLocaleTimeString("zh-CN", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit"
      })}`
    : "尚未同步";

  secondaryLimit.classList.toggle("hidden", !secondary);
  if (secondary) {
    secondaryLabel.textContent = formatWindow(secondary.windowMinutes);
    secondaryPercent.textContent = `已用 ${Math.round(secondary.usedPercent)}%`;
    secondaryBar.style.width = `${secondary.usedPercent}%`;
  }
}

function applySettings(value: WidgetSettings): void {
  settings = value;
  widget.classList.toggle("expanded", value.expanded);
  details.setAttribute("aria-hidden", String(!value.expanded));
  expandButton.setAttribute("aria-expanded", String(value.expanded));
  expandButton.setAttribute("aria-label", value.expanded ? "收起详情" : "展开详情");
  pinButton.classList.toggle("active", value.alwaysOnTop);
  applyAppearance(value.themeColor, value.surfaceOpacity);
}

function hexToRgb(hex: string): [number, number, number] {
  const normalized = /^#[0-9a-f]{6}$/i.test(hex) ? hex.slice(1) : "65E5C6";
  return [
    Number.parseInt(normalized.slice(0, 2), 16),
    Number.parseInt(normalized.slice(2, 4), 16),
    Number.parseInt(normalized.slice(4, 6), 16)
  ];
}

function applyAppearance(color: string, opacity: number): void {
  const [red, green, blue] = hexToRgb(color);
  const safeOpacity = Math.min(1, Math.max(0.55, opacity));
  document.documentElement.style.setProperty("--accent", color);
  document.documentElement.style.setProperty("--accent-rgb", `${red}, ${green}, ${blue}`);
  document.documentElement.style.setProperty("--theme-rgb", `${red}, ${green}, ${blue}`);
  document.documentElement.style.setProperty("--surface-opacity", safeOpacity.toFixed(2));
  themeColor.value = color;
  surfaceOpacity.value = String(Math.round(safeOpacity * 100));
  opacityValue.value = `${Math.round(safeOpacity * 100)}%`;
}

expandButton.addEventListener("click", async () => {
  if (!settings) return;
  applySettings(await window.widgetApi.updateSettings({ expanded: !settings.expanded }));
});

pinButton.addEventListener("click", async () => {
  if (!settings) return;
  applySettings(
    await window.widgetApi.updateSettings({ alwaysOnTop: !settings.alwaysOnTop })
  );
});

hideButton.addEventListener("click", () => void window.widgetApi.hide());
dashboardButton.addEventListener("click", () => void window.widgetApi.openDashboard());

themeColor.addEventListener("input", () => {
  applyAppearance(themeColor.value, Number(surfaceOpacity.value) / 100);
});
themeColor.addEventListener("change", async () => {
  applySettings(await window.widgetApi.updateSettings({ themeColor: themeColor.value }));
});

surfaceOpacity.addEventListener("input", () => {
  applyAppearance(themeColor.value, Number(surfaceOpacity.value) / 100);
});
surfaceOpacity.addEventListener("change", async () => {
  applySettings(
    await window.widgetApi.updateSettings({
      surfaceOpacity: Number(surfaceOpacity.value) / 100
    })
  );
});

window.widgetApi.onSnapshot(render);

setInterval(() => {
  if (!snapshot) return;
  renderWorkStatus(snapshot);
  const primary = mostConstrained(snapshot.windows);
  if (primary) resetCountdown.textContent = formatCountdown(primary.resetsAt);
  statusText.textContent = statusLabel(snapshot);
}, 1000);

void Promise.all([window.widgetApi.getSnapshot(), window.widgetApi.getSettings()]).then(
  ([initialSnapshot, initialSettings]) => {
    render(initialSnapshot);
    applySettings(initialSettings);
  }
);
