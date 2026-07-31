import test from "node:test";
import assert from "node:assert/strict";
import {
  collectNewAlerts,
  pruneNotifications,
  thresholdKey
} from "../main/alert-tracker.js";
import type { UsageSnapshot, UsageWindow } from "../shared/types.js";

function snapshot(usedPercent: number, resetsAt = 100): UsageSnapshot {
  return {
    status: "live",
    windows: [
      {
        id: "primary",
        usedPercent,
        remainingPercent: 100 - usedPercent,
        windowMinutes: 300,
        resetsAt
      }
    ],
    credits: null,
    tokens: null,
    updatedAt: new Date().toISOString(),
    sourceFile: "session.jsonl",
    sessionId: null,
    work: null,
    message: null
  };
}

test("emits threshold alerts once per reset window", () => {
  const at75 = snapshot(75);
  const alerts = collectNewAlerts(at75, {});
  assert.deepEqual(alerts.map((alert) => alert.threshold), [75]);

  const notified = { [alerts[0]!.key]: true } as Record<string, true>;
  assert.equal(collectNewAlerts(snapshot(80), notified).length, 0);
  assert.deepEqual(
    collectNewAlerts(snapshot(91), notified).map((alert) => alert.threshold),
    [90]
  );
});

test("a new reset timestamp creates a new notification key", () => {
  const oldWindow = snapshot(80, 100).windows[0] as UsageWindow;
  const notified = { [thresholdKey(oldWindow, 75)]: true } as Record<string, true>;
  assert.equal(collectNewAlerts(snapshot(80, 200), notified).length, 1);
  assert.deepEqual(pruneNotifications(snapshot(80, 200), notified), {});
});

test("90 percent initial state emits both crossed thresholds", () => {
  assert.deepEqual(
    collectNewAlerts(snapshot(95), {}).map((alert) => alert.threshold),
    [75, 90]
  );
});
