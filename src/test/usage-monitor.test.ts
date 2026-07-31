import test from "node:test";
import assert from "node:assert/strict";
import { appendFile, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { UsageMonitor } from "../main/usage-monitor.js";
import type { UsageSnapshot } from "../shared/types.js";

function line(percent: number, timestamp: string): string {
  return JSON.stringify({
    timestamp,
    type: "event_msg",
    payload: {
      type: "token_count",
      info: {
        total_token_usage: {
          input_tokens: percent * 100,
          cached_input_tokens: 0,
          output_tokens: 10,
          reasoning_output_tokens: 0,
          total_tokens: percent * 100 + 10
        }
      },
      rate_limits: {
        primary: {
          used_percent: percent,
          window_minutes: 300,
          resets_at: 1785656538
        },
        secondary: null,
        credits: { has_credits: false, unlimited: false, balance: "0" }
      }
    }
  });
}

test("selects newest event across files and follows appends", async () => {
  const root = path.join(os.tmpdir(), `codex-widget-${process.pid}-${Date.now()}`);
  const day = path.join(root, "2026", "07", "28");
  await mkdir(day, { recursive: true });
  const first = path.join(day, "first.jsonl");
  const second = path.join(day, "second.jsonl");
  await writeFile(
    first,
    `${line(20, "2026-07-28T01:00:00.000Z")}\n${JSON.stringify({ type: "message", payload: "private" })}\n`
  );
  await writeFile(second, `${line(30, "2026-07-28T02:00:00.000Z")}\n`);

  const monitor = new UsageMonitor(root);
  try {
    const initial = await monitor.start();
    assert.equal(initial.windows[0]?.usedPercent, 30);

    const updated = new Promise<UsageSnapshot>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("watch update timed out")), 1900);
      monitor.on("snapshot", (value: UsageSnapshot) => {
        if (value.windows[0]?.usedPercent === 45) {
          clearTimeout(timeout);
          resolve(value);
        }
      });
    });
    await appendFile(first, `${line(45, "2026-07-28T03:00:00.000Z")}\n`);
    assert.equal((await updated).windows[0]?.usedPercent, 45);
  } finally {
    monitor.stop();
    await rm(root, { recursive: true, force: true });
  }
});

test("keeps a truncated line until the remaining bytes arrive", async () => {
  const root = path.join(os.tmpdir(), `codex-widget-partial-${process.pid}-${Date.now()}`);
  await mkdir(root, { recursive: true });
  const file = path.join(root, "partial.jsonl");
  const full = line(61, "2026-07-28T04:00:00.000Z");
  const midpoint = Math.floor(full.length / 2);
  await writeFile(file, full.slice(0, midpoint));

  const monitor = new UsageMonitor(root);
  try {
    await monitor.start();
    assert.equal(monitor.getSnapshot().status, "waiting");
    await appendFile(file, `${full.slice(midpoint)}\n`);
    await monitor.refreshFile(file);
    assert.equal(monitor.getSnapshot().windows[0]?.usedPercent, 61);
  } finally {
    monitor.stop();
    await rm(root, { recursive: true, force: true });
  }
});

test("polling updates usage when recursive file watching is unavailable", async () => {
  const root = path.join(os.tmpdir(), `codex-widget-poll-${process.pid}-${Date.now()}`);
  await mkdir(root, { recursive: true });
  const file = path.join(root, "poll.jsonl");
  await writeFile(file, `${line(23, "2026-07-28T05:00:00.000Z")}\n`);

  const monitor = new UsageMonitor(root, {
    watchEnabled: false,
    pollIntervalMs: 40
  });
  try {
    await monitor.start();
    assert.equal(monitor.getSnapshot().windows[0]?.usedPercent, 23);

    const updated = new Promise<UsageSnapshot>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("poll update timed out")), 700);
      monitor.on("snapshot", (value: UsageSnapshot) => {
        if (value.windows[0]?.usedPercent === 0) {
          clearTimeout(timeout);
          resolve(value);
        }
      });
    });
    await appendFile(file, `${line(0, "2026-07-30T00:00:00.000Z")}\n`);
    assert.equal((await updated).windows[0]?.usedPercent, 0);
  } finally {
    monitor.stop();
    await rm(root, { recursive: true, force: true });
  }
});
