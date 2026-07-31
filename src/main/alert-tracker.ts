import type { UsageSnapshot, UsageWindow } from "../shared/types.js";

export interface UsageAlert {
  key: string;
  threshold: 75 | 90;
  window: UsageWindow;
}

export function thresholdKey(window: UsageWindow, threshold: 75 | 90): string {
  return `${window.id}:${window.resetsAt}:${threshold}`;
}

export function collectNewAlerts(
  snapshot: UsageSnapshot,
  notified: Record<string, true>
): UsageAlert[] {
  const alerts: UsageAlert[] = [];
  for (const window of snapshot.windows) {
    for (const threshold of [75, 90] as const) {
      const key = thresholdKey(window, threshold);
      if (window.usedPercent >= threshold && !notified[key]) {
        alerts.push({ key, threshold, window });
      }
    }
  }
  return alerts;
}

export function pruneNotifications(
  snapshot: UsageSnapshot,
  notified: Record<string, true>
): Record<string, true> {
  const activePrefixes = new Set(
    snapshot.windows.map((window) => `${window.id}:${window.resetsAt}:`)
  );
  return Object.fromEntries(
    Object.entries(notified).filter(([key]) =>
      [...activePrefixes].some((prefix) => key.startsWith(prefix))
    )
  ) as Record<string, true>;
}
