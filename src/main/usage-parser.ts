import path from "node:path";
import type {
  CreditState,
  TokenStats,
  UsageSnapshot,
  UsageWindow
} from "../shared/types.js";

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return value;
}

function nonNegativeInteger(value: unknown, fallback = 0): number {
  const parsed = finiteNumber(value);
  return parsed === null ? fallback : Math.max(0, Math.round(parsed));
}

function normalizeWindow(
  id: "primary" | "secondary",
  value: unknown
): UsageWindow | null {
  if (!isRecord(value)) return null;
  const usedPercent = finiteNumber(value.used_percent);
  const windowMinutes = finiteNumber(value.window_minutes);
  const resetsAt = finiteNumber(value.resets_at);
  if (usedPercent === null || windowMinutes === null || resetsAt === null) return null;

  const used = Math.min(100, Math.max(0, usedPercent));
  return {
    id,
    usedPercent: used,
    remainingPercent: Math.max(0, 100 - used),
    windowMinutes: Math.max(1, Math.round(windowMinutes)),
    resetsAt: Math.round(resetsAt)
  };
}

function normalizeCredits(value: unknown): CreditState | null {
  if (!isRecord(value)) return null;
  return {
    hasCredits: value.has_credits === true,
    unlimited: value.unlimited === true,
    balance:
      typeof value.balance === "string"
        ? value.balance
        : typeof value.balance === "number"
          ? String(value.balance)
          : "0"
  };
}

function normalizeTokens(info: UnknownRecord): TokenStats | null {
  const total = info.total_token_usage;
  if (!isRecord(total)) return null;
  return {
    inputTokens: nonNegativeInteger(total.input_tokens),
    cachedInputTokens: nonNegativeInteger(total.cached_input_tokens),
    outputTokens: nonNegativeInteger(total.output_tokens),
    reasoningOutputTokens: nonNegativeInteger(total.reasoning_output_tokens),
    totalTokens: nonNegativeInteger(total.total_tokens),
    modelContextWindow:
      finiteNumber(info.model_context_window) === null
        ? null
        : nonNegativeInteger(info.model_context_window)
  };
}

function sessionIdFromFile(sourceFile: string): string | null {
  const match = path.basename(sourceFile).match(/([0-9a-f]{8}-[0-9a-f-]{27,})\.jsonl$/i);
  return match?.[1] ?? null;
}

export function parseTokenCountLine(
  line: string,
  sourceFile: string
): UsageSnapshot | null {
  if (!line.includes('"type":"token_count"')) return null;

  let event: unknown;
  try {
    event = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isRecord(event) || event.type !== "event_msg" || !isRecord(event.payload)) {
    return null;
  }
  const payload = event.payload;
  if (payload.type !== "token_count") return null;

  const info = isRecord(payload.info) ? payload.info : {};
  const rateLimits = isRecord(payload.rate_limits)
    ? payload.rate_limits
    : isRecord(info.rate_limits)
      ? info.rate_limits
      : null;
  if (!rateLimits) return null;

  const windows = [
    normalizeWindow("primary", rateLimits.primary),
    normalizeWindow("secondary", rateLimits.secondary)
  ].filter((window): window is UsageWindow => window !== null);

  if (windows.length === 0 && !isRecord(rateLimits.credits)) return null;

  const timestamp =
    typeof event.timestamp === "string" && !Number.isNaN(Date.parse(event.timestamp))
      ? event.timestamp
      : new Date().toISOString();

  return {
    status: "live",
    windows,
    credits: normalizeCredits(rateLimits.credits),
    tokens: normalizeTokens(info),
    updatedAt: timestamp,
    sourceFile,
    sessionId: sessionIdFromFile(sourceFile),
    work: null,
    message: null
  };
}

export function waitingSnapshot(message = "等待 Codex 活动"): UsageSnapshot {
  return {
    status: "waiting",
    windows: [],
    credits: null,
    tokens: null,
    updatedAt: null,
    sourceFile: null,
    sessionId: null,
    work: null,
    message
  };
}

export function errorSnapshot(
  message: string,
  previous?: UsageSnapshot
): UsageSnapshot {
  return {
    ...(previous ?? waitingSnapshot()),
    status: "error",
    message
  };
}

export function snapshotTimestamp(snapshot: UsageSnapshot): number {
  if (!snapshot.updatedAt) return 0;
  const value = Date.parse(snapshot.updatedAt);
  return Number.isFinite(value) ? value : 0;
}
