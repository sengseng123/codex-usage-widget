import test from "node:test";
import assert from "node:assert/strict";
import {
  newestVisibleWorkStatus,
  parseWorkStatusLine
} from "../main/work-status-parser.js";

const file = "rollout-019fa693-be61-7a21-874c-eddbcb8585a4.jsonl";

function event(payload: Record<string, unknown>, timestamp = "2026-07-28T03:00:00.000Z"): string {
  return JSON.stringify({ timestamp, type: "event_msg", payload });
}

function item(payload: Record<string, unknown>, timestamp = "2026-07-28T03:00:00.000Z"): string {
  return JSON.stringify({ timestamp, type: "response_item", payload });
}

test("maps task lifecycle and reasoning events", () => {
  assert.equal(parseWorkStatusLine(event({ type: "task_started" }), file)?.state, "working");
  assert.equal(parseWorkStatusLine(event({ type: "agent_reasoning", text: "private" }), file)?.state, "thinking");
  const done = parseWorkStatusLine(event({ type: "task_complete" }), file);
  assert.equal(done?.state, "done");
  assert.equal(done?.active, false);
});

test("maps tool activity without retaining tool input", () => {
  const tool = parseWorkStatusLine(
    item({ type: "function_call", name: "shell_command", arguments: "{\"command\":\"private\"}" }),
    file
  );
  assert.equal(tool?.state, "tool");
  assert.equal(Object.prototype.hasOwnProperty.call(tool, "arguments"), false);

  const output = parseWorkStatusLine(
    item({ type: "function_call_output", call_id: "1", output: "private" }),
    file
  );
  assert.equal(output?.state, "working");
});

test("detects user input and elevated approval waits", () => {
  assert.equal(
    parseWorkStatusLine(
      item({ type: "function_call", name: "request_user_input", arguments: "{}" }),
      file
    )?.state,
    "waiting"
  );
  assert.equal(
    parseWorkStatusLine(
      item({
        type: "function_call",
        name: "shell_command",
        arguments: "{\"sandbox_permissions\":\"require_escalated\"}"
      }),
      file
    )?.state,
    "waiting"
  );
});

test("active work wins over a newer completed task in another session", () => {
  const active = parseWorkStatusLine(
    event({ type: "agent_reasoning" }, "2026-07-28T03:00:00.000Z"),
    file
  )!;
  const completed = parseWorkStatusLine(
    event({ type: "task_complete" }, "2026-07-28T04:00:00.000Z"),
    "other.jsonl"
  )!;
  assert.equal(newestVisibleWorkStatus([active, completed])?.state, "thinking");
});
