import test from "node:test";
import assert from "node:assert/strict";
import {
  errorSnapshot,
  parseTokenCountLine,
  waitingSnapshot
} from "../main/usage-parser.js";

function event(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    timestamp: "2026-07-28T02:37:28.102Z",
    type: "event_msg",
    payload: {
      type: "token_count",
      info: {
        total_token_usage: {
          input_tokens: 1000,
          cached_input_tokens: 400,
          output_tokens: 80,
          reasoning_output_tokens: 20,
          total_tokens: 1080
        },
        model_context_window: 258400
      },
      rate_limits: {
        limit_id: "codex",
        primary: { used_percent: 25, window_minutes: 300, resets_at: 1785656538 },
        secondary: null,
        credits: { has_credits: false, unlimited: false, balance: "0" },
        ...overrides
      }
    }
  });
}

test("parses one quota window, credits and token totals", () => {
  const parsed = parseTokenCountLine(
    event(),
    "rollout-019fa693-be61-7a21-874c-eddbcb8585a4.jsonl"
  );
  assert.ok(parsed);
  assert.equal(parsed.windows.length, 1);
  assert.equal(parsed.windows[0]?.usedPercent, 25);
  assert.equal(parsed.windows[0]?.remainingPercent, 75);
  assert.equal(parsed.credits?.hasCredits, false);
  assert.equal(parsed.tokens?.cachedInputTokens, 400);
  assert.equal(parsed.sessionId, "019fa693-be61-7a21-874c-eddbcb8585a4");
  assert.equal(parsed.work, null);
});

test("parses primary and secondary quota windows", () => {
  const parsed = parseTokenCountLine(
    event({
      secondary: { used_percent: 82.5, window_minutes: 10080, resets_at: 1786000000 }
    }),
    "session.jsonl"
  );
  assert.equal(parsed?.windows.length, 2);
  assert.equal(parsed?.windows[1]?.id, "secondary");
  assert.equal(parsed?.windows[1]?.usedPercent, 82.5);
});

test("supports unlimited credit state and unknown extra fields", () => {
  const parsed = parseTokenCountLine(
    event({
      credits: { has_credits: true, unlimited: true, balance: "∞", future_field: 1 },
      future_limit: { any: "value" }
    }),
    "session.jsonl"
  );
  assert.equal(parsed?.credits?.unlimited, true);
  assert.equal(parsed?.credits?.balance, "∞");
});

test("ignores malformed, truncated and unrelated lines", () => {
  assert.equal(parseTokenCountLine('{"type":"token_count"', "session.jsonl"), null);
  assert.equal(parseTokenCountLine('{"type":"message"}', "session.jsonl"), null);
  assert.equal(parseTokenCountLine("plain text", "session.jsonl"), null);
});

test("preserves last snapshot when presenting an error", () => {
  const prior = parseTokenCountLine(event(), "session.jsonl")!;
  const failed = errorSnapshot("failed", prior);
  assert.equal(failed.status, "error");
  assert.equal(failed.windows[0]?.usedPercent, 25);
  assert.equal(failed.message, "failed");
  assert.equal(waitingSnapshot().status, "waiting");
});
