import { EventEmitter } from "node:events";
import {
  closeSync,
  existsSync,
  openSync,
  readSync,
  statSync,
  watch,
  type FSWatcher
} from "node:fs";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import {
  errorSnapshot,
  parseTokenCountLine,
  snapshotTimestamp,
  waitingSnapshot
} from "./usage-parser.js";
import type { UsageSnapshot } from "../shared/types.js";
import type { WorkStatus } from "../shared/types.js";
import {
  newestVisibleWorkStatus,
  parseWorkStatusLine
} from "./work-status-parser.js";

interface FileCursor {
  offset: number;
  remainder: string;
}

interface UsageMonitorOptions {
  watchEnabled?: boolean;
  pollIntervalMs?: number;
}

const MAX_INITIAL_FILES = 100;
const TAIL_BYTES = 512 * 1024;

async function collectSessionFiles(
  root: string
): Promise<Array<{ path: string; mtimeMs: number; size: number }>> {
  const found: Array<{ path: string; mtimeMs: number; size: number }> = [];

  async function walk(directory: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });
    await Promise.all(
      entries.map(async (entry) => {
        const fullPath = path.join(directory, entry.name);
        if (entry.isDirectory()) {
          await walk(fullPath);
        } else if (entry.isFile() && entry.name.endsWith(".jsonl")) {
          const fileStat = await stat(fullPath);
          found.push({
            path: fullPath,
            mtimeMs: fileStat.mtimeMs,
            size: fileStat.size
          });
        }
      })
    );
  }

  await walk(root);
  return found.sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, MAX_INITIAL_FILES);
}

function readTail(filePath: string): { text: string; size: number; remainder: string } {
  const fileStat = statSync(filePath);
  const length = Math.min(fileStat.size, TAIL_BYTES);
  const start = Math.max(0, fileStat.size - length);
  const buffer = Buffer.alloc(length);
  const handle = openSync(filePath, "r");
  try {
    readSync(handle, buffer, 0, length, start);
  } finally {
    closeSync(handle);
  }
  const text = buffer.toString("utf8");
  const lastBreak = text.lastIndexOf("\n");
  const remainder = lastBreak === text.length - 1 ? "" : text.slice(lastBreak + 1);
  return { text, size: fileStat.size, remainder };
}

function lastSnapshotFromText(text: string, sourceFile: string): UsageSnapshot | null {
  const lines = text.split(/\r?\n/);
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const snapshot = parseTokenCountLine(lines[index] ?? "", sourceFile);
    if (snapshot) return snapshot;
  }
  return null;
}

function lastWorkStatusFromText(text: string, sourceFile: string): WorkStatus | null {
  let latest: WorkStatus | null = null;
  for (const line of text.split(/\r?\n/)) {
    const candidate = parseWorkStatusLine(line, sourceFile);
    if (candidate) latest = candidate;
  }
  return latest;
}

export class UsageMonitor extends EventEmitter {
  private watcher: FSWatcher | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private polling = false;
  private cursors = new Map<string, FileCursor>();
  private pending = new Map<string, NodeJS.Timeout>();
  private workByFile = new Map<string, WorkStatus>();
  private snapshot: UsageSnapshot = waitingSnapshot();

  private readonly watchEnabled: boolean;
  private readonly pollIntervalMs: number;

  constructor(
    private readonly sessionsRoot: string,
    options: UsageMonitorOptions = {}
  ) {
    super();
    this.watchEnabled = options.watchEnabled !== false;
    this.pollIntervalMs = options.pollIntervalMs ?? 1500;
  }

  getSnapshot(): UsageSnapshot {
    return this.snapshot;
  }

  async start(): Promise<UsageSnapshot> {
    await this.refresh();
    this.startWatcher();
    this.startPolling();
    return this.snapshot;
  }

  stop(): void {
    this.watcher?.close();
    this.watcher = null;
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
    for (const timer of this.pending.values()) clearTimeout(timer);
    this.pending.clear();
  }

  async refresh(): Promise<UsageSnapshot> {
    if (!existsSync(this.sessionsRoot)) {
      this.update(errorSnapshot("未找到 Codex 会话目录", this.snapshot));
      return this.snapshot;
    }

    try {
      const files = await collectSessionFiles(this.sessionsRoot);
      let newest: UsageSnapshot | null = null;
      for (const file of files) {
        const tail = readTail(file.path);
        this.cursors.set(file.path, { offset: tail.size, remainder: tail.remainder });
        const candidate = lastSnapshotFromText(tail.text, file.path);
        const work = lastWorkStatusFromText(tail.text, file.path);
        if (work) this.workByFile.set(file.path, work);
        if (candidate && (!newest || snapshotTimestamp(candidate) > snapshotTimestamp(newest))) {
          newest = candidate;
        }
      }
      const work = newestVisibleWorkStatus(this.workByFile.values());
      if (newest) this.update({ ...newest, work });
      else if (this.snapshot.updatedAt === null) this.update({ ...waitingSnapshot(), work });
      else this.update({ ...this.snapshot, work });
    } catch {
      this.update(errorSnapshot("暂时无法读取 Codex 用量", this.snapshot));
    }
    return this.snapshot;
  }

  async refreshFile(filePath: string): Promise<void> {
    if (!filePath.endsWith(".jsonl") || !existsSync(filePath)) return;
    try {
      const fileStat = statSync(filePath);
      let cursor = this.cursors.get(filePath);
      if (!cursor || fileStat.size < cursor.offset) {
        cursor = { offset: 0, remainder: "" };
      }
      if (fileStat.size === cursor.offset) return;

      const size = fileStat.size - cursor.offset;
      const buffer = Buffer.alloc(size);
      const handle = openSync(filePath, "r");
      try {
        readSync(handle, buffer, 0, size, cursor.offset);
      } finally {
        closeSync(handle);
      }

      const combined = cursor.remainder + buffer.toString("utf8");
      const lines = combined.split(/\r?\n/);
      const endsWithBreak = combined.endsWith("\n");
      const remainder = endsWithBreak ? "" : (lines.pop() ?? "");
      this.cursors.set(filePath, { offset: fileStat.size, remainder });

      for (const line of lines) {
        const work = parseWorkStatusLine(line, filePath);
        if (work) {
          this.workByFile.set(filePath, work);
          this.update({
            ...this.snapshot,
            work: newestVisibleWorkStatus(this.workByFile.values())
          });
        }
        const candidate = parseTokenCountLine(line, filePath);
        if (
          candidate &&
          snapshotTimestamp(candidate) >= snapshotTimestamp(this.snapshot)
        ) {
          this.update({
            ...candidate,
            work: newestVisibleWorkStatus(this.workByFile.values())
          });
        }
      }
    } catch {
      this.update(errorSnapshot("Codex 用量更新失败，已保留上次数据", this.snapshot));
    }
  }

  private startWatcher(): void {
    if (!this.watchEnabled || this.watcher || !existsSync(this.sessionsRoot)) return;
    try {
      this.watcher = watch(
        this.sessionsRoot,
        { recursive: true },
        (_eventType, filename) => {
          if (!filename || !filename.toString().endsWith(".jsonl")) return;
          const filePath = path.join(this.sessionsRoot, filename.toString());
          const existing = this.pending.get(filePath);
          if (existing) clearTimeout(existing);
          this.pending.set(
            filePath,
            setTimeout(() => {
              this.pending.delete(filePath);
              void this.refreshFile(filePath);
            }, 180)
          );
        }
      );
      this.watcher.on("error", () => {
        this.watcher?.close();
        this.watcher = null;
      });
    } catch {
      this.watcher = null;
    }
  }

  private startPolling(): void {
    if (
      this.pollTimer ||
      this.pollIntervalMs <= 0 ||
      !existsSync(this.sessionsRoot)
    ) {
      return;
    }
    this.pollTimer = setInterval(() => {
      void this.pollChangedFiles();
    }, this.pollIntervalMs);
    this.pollTimer.unref();
  }

  private async pollChangedFiles(): Promise<void> {
    if (this.polling) return;
    this.polling = true;
    try {
      const files = await collectSessionFiles(this.sessionsRoot);
      for (const file of files) {
        const cursor = this.cursors.get(file.path);
        if (!cursor || cursor.offset !== file.size) {
          await this.refreshFile(file.path);
        }
      }
    } catch {
      if (this.snapshot.updatedAt === null) {
        this.update(errorSnapshot("暂时无法轮询 Codex 用量", this.snapshot));
      }
    } finally {
      this.polling = false;
    }
  }

  private update(snapshot: UsageSnapshot): void {
    this.snapshot = snapshot;
    this.emit("snapshot", snapshot);
  }
}
