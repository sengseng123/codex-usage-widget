import path from "node:path";
import type { WorkState, WorkStatus } from "../shared/types.js";

function eventTimestamp(line: string): string {
  const match = line.match(/^\{"timestamp":"([^"]+)"/);
  if (match?.[1] && !Number.isNaN(Date.parse(match[1]))) return match[1];
  return new Date().toISOString();
}

function sessionIdFromFile(sourceFile: string): string | null {
  const match = path.basename(sourceFile).match(/([0-9a-f]{8}-[0-9a-f-]{27,})\.jsonl$/i);
  return match?.[1] ?? null;
}

function status(
  state: WorkState,
  active: boolean,
  line: string,
  sourceFile: string
): WorkStatus {
  return {
    state,
    active,
    updatedAt: eventTimestamp(line),
    sessionId: sessionIdFromFile(sourceFile)
  };
}

/**
 * Detects work lifecycle events without retaining prompts, replies, tool input,
 * or tool output. Most branches only inspect stable event markers. Tool-call
 * branches inspect the tool name and whether an approval flag is present.
 */
export function parseWorkStatusLine(
  line: string,
  sourceFile: string
): WorkStatus | null {
  if (line.includes('"type":"task_started"')) {
    return status("working", true, line, sourceFile);
  }
  if (line.includes('"type":"task_complete"')) {
    return status("done", false, line, sourceFile);
  }
  if (line.includes('"type":"agent_reasoning"')) {
    return status("thinking", true, line, sourceFile);
  }

  const isToolCall =
    line.includes('"type":"function_call"') ||
    line.includes('"type":"custom_tool_call"') ||
    line.includes('"type":"tool_search_call"');
  if (isToolCall) {
    const waitingForUser =
      line.includes('"name":"request_user_input"') ||
      line.includes("require_escalated");
    return status(waitingForUser ? "waiting" : "tool", true, line, sourceFile);
  }

  const isToolResult =
    line.includes('"type":"function_call_output"') ||
    line.includes('"type":"custom_tool_call_output"') ||
    line.includes('"type":"tool_search_output"') ||
    line.includes('"type":"patch_apply_end"') ||
    line.includes('"type":"mcp_tool_call_end"') ||
    line.includes('"type":"web_search_end"');
  if (isToolResult) {
    return status("working", true, line, sourceFile);
  }

  return null;
}

export function newestVisibleWorkStatus(
  statuses: Iterable<WorkStatus>
): WorkStatus | null {
  const values = [...statuses];
  const active = values.filter((value) => value.active);
  const candidates = active.length > 0 ? active : values;
  return (
    candidates.sort(
      (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
    )[0] ?? null
  );
}
