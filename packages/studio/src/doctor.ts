import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { freemem, homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { migrations, schemaVersion } from "./db.js";
import { findYtDlp, newestYtDlp, type YtDlp } from "./ingest/download.js";
import { freeDiskBytes, isLockHeld, MIN_FREE_GB } from "./lock.js";
import { databasePath, workspaceDir } from "./paths.js";

const GB = 1024 ** 3;
const MIN_FREE_MEM_GB = 4;
const WORKSPACE_WARN_GB = 32;
const WORKSPACE_MAX_GB = 40;
const MIN_NODE = [22, 19] as const;

export type Facts = {
  node: string;
  ffmpeg: string | null;
  ffprobe: string | null;
  ytDlp: readonly YtDlp[];
  freeBytes: number;
  workspaceBytes: number;
  freeMemoryBytes: number;
  lockHeld: boolean;
  useG1Credits: boolean | null;
  pendingMigrations: number;
};
type Check = { id: string; status: "ok" | "warn" | "fail"; detail: string };

/** FFmpeg is always used as an external program; see the license policy. */
function versionOf(tool: string): string | null {
  const result = spawnSync(tool, ["-version"], { encoding: "utf8", timeout: 10_000, windowsHide: true });
  return result.status === 0 ? result.stdout : null;
}

function sizeOf(dir: string): number {
  if (!existsSync(dir)) return 0;
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .reduce((total, entry) => total + statSync(join(entry.parentPath, entry.name)).size, 0);
}

function readG1Credits(): boolean | null {
  const home = homedir();
  const candidates = [
    join(home, ".gemini", "config", "config.json"),
    join(home, ".gemini", "antigravity", "settings.json"),
  ];
  let sawFalse = false;
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8")) as {
        useG1Credits?: unknown;
        userSettings?: { useG1Credits?: unknown };
      };
      const value = parsed.userSettings?.useG1Credits ?? parsed.useG1Credits;
      if (value === true) return true;
      if (value === false) sawFalse = true;
    } catch {
      return null;
    }
  }
  return sawFalse ? false : null;
}

function pendingMigrations(root: string): number {
  const total = migrations("local").length;
  if (!existsSync(databasePath(root))) return total;
  const db = new DatabaseSync(databasePath(root), { readOnly: true });
  try {
    return total - schemaVersion(db);
  } finally {
    db.close();
  }
}

export function readFacts(root: string): Facts {
  return {
    node: process.versions.node,
    ffmpeg: versionOf("ffmpeg"),
    ffprobe: versionOf("ffprobe"),
    ytDlp: findYtDlp(),
    freeBytes: freeDiskBytes(root),
    workspaceBytes: sizeOf(workspaceDir(root)),
    freeMemoryBytes: freemem(),
    lockHeld: isLockHeld(root),
    useG1Credits: readG1Credits(),
    pendingMigrations: pendingMigrations(root),
  };
}

export function diagnose(facts: Facts): { ok: boolean; checks: Check[] } {
  const [major = 0, minor = 0] = facts.node.split(".").map(Number);
  const nodeOk = major > MIN_NODE[0] || (major === MIN_NODE[0] && minor >= MIN_NODE[1]);
  const free = facts.freeBytes / GB;
  const used = facts.workspaceBytes / GB;
  const freeMem = facts.freeMemoryBytes / GB;
  const ytDlp = newestYtDlp(facts.ytDlp);
  const x264 = facts.ffmpeg?.includes("--enable-libx264") ?? false;

  const checks: Check[] = [
    { id: "node", status: nodeOk ? "ok" : "fail", detail: `${facts.node} (minimum ${MIN_NODE.join(".")})` },
    {
      id: "ffmpeg",
      status: x264 ? "ok" : "fail",
      detail: facts.ffmpeg
        ? `${facts.ffmpeg.split("\n")[0]}${x264 ? "" : ", without libx264"}`
        : "not in PATH",
    },
    {
      id: "ffprobe",
      status: facts.ffprobe ? "ok" : "fail",
      detail: facts.ffprobe?.split("\n")[0] ?? "not in PATH",
    },
    {
      id: "yt-dlp",
      status: facts.ytDlp.length === 1 ? "ok" : "warn",
      detail: ytDlp
        ? `${ytDlp.version} in ${ytDlp.path}${facts.ytDlp.length > 1 ? `; there are ${facts.ytDlp.length} copies, remove the old ones` : ""}`
        : "not in PATH; only needed to ingest from a URL",
    },
    {
      id: "disk",
      status: free >= MIN_FREE_GB ? "ok" : "fail",
      detail: `${free.toFixed(1)} GB free (minimum ${MIN_FREE_GB})`,
    },
    {
      id: "workspace",
      status: used >= WORKSPACE_MAX_GB ? "fail" : used >= WORKSPACE_WARN_GB ? "warn" : "ok",
      detail: `${used.toFixed(1)} of ${WORKSPACE_MAX_GB} GB`,
    },
    {
      id: "memory",
      status: freeMem >= MIN_FREE_MEM_GB ? "ok" : "warn",
      detail: `${freeMem.toFixed(1)} GB free (recommended ${MIN_FREE_MEM_GB} GB before heavy jobs)`,
    },
    {
      id: "lock",
      status: facts.lockHeld ? "warn" : "ok",
      detail: facts.lockHeld ? "another heavy job holds the lock" : "free",
    },
    {
      id: "g1-credits",
      status: facts.useG1Credits === true ? "fail" : facts.useG1Credits === false ? "ok" : "warn",
      detail:
        facts.useG1Credits === true
          ? "enabled: disable useG1Credits in agy settings"
          : facts.useG1Credits === false
            ? "disabled"
            : "not found in known agy settings files; confirm useG1Credits is disabled",
    },
    {
      id: "database",
      status: facts.pendingMigrations === 0 ? "ok" : "fail",
      detail: facts.pendingMigrations === 0 ? "up to date" : "run `vs db migrate`",
    },
  ];
  return { ok: checks.every((c) => c.status !== "fail"), checks };
}
