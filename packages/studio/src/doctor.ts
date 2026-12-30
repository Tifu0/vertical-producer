import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, statfsSync, statSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { localMigrations, schemaVersion } from "./db.js";
import { databasePath, workspaceDir } from "./paths.js";

const GB = 1024 ** 3;
const MIN_FREE_GB = 10;
const WORKSPACE_WARN_GB = 32;
const WORKSPACE_MAX_GB = 40;
const MIN_NODE = [22, 19] as const;

export type Facts = {
  node: string;
  ffmpeg: string | null;
  ffprobe: string | null;
  freeBytes: number;
  workspaceBytes: number;
  pendingMigrations: number;
};
type Check = { id: string; status: "ok" | "warn" | "fail"; detail: string };

/** FFmpeg se usa siempre como programa externo; ver la política de licencias. */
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

function pendingMigrations(root: string): number {
  const total = localMigrations().length;
  if (!existsSync(databasePath(root))) return total;
  const db = new DatabaseSync(databasePath(root), { readOnly: true });
  try {
    return total - schemaVersion(db);
  } finally {
    db.close();
  }
}

export function readFacts(root: string): Facts {
  const disk = statfsSync(root);
  return {
    node: process.versions.node,
    ffmpeg: versionOf("ffmpeg"),
    ffprobe: versionOf("ffprobe"),
    freeBytes: disk.bavail * disk.bsize,
    workspaceBytes: sizeOf(workspaceDir(root)),
    pendingMigrations: pendingMigrations(root),
  };
}

export function diagnose(facts: Facts): { ok: boolean; checks: Check[] } {
  const [major = 0, minor = 0] = facts.node.split(".").map(Number);
  const nodeOk = major > MIN_NODE[0] || (major === MIN_NODE[0] && minor >= MIN_NODE[1]);
  const free = facts.freeBytes / GB;
  const used = facts.workspaceBytes / GB;
  const x264 = facts.ffmpeg?.includes("--enable-libx264") ?? false;

  const checks: Check[] = [
    { id: "node", status: nodeOk ? "ok" : "fail", detail: `${facts.node} (mínimo ${MIN_NODE.join(".")})` },
    {
      id: "ffmpeg",
      status: x264 ? "ok" : "fail",
      detail: facts.ffmpeg
        ? `${facts.ffmpeg.split("\n")[0]}${x264 ? "" : ", sin libx264"}`
        : "no está en el PATH",
    },
    {
      id: "ffprobe",
      status: facts.ffprobe ? "ok" : "fail",
      detail: facts.ffprobe?.split("\n")[0] ?? "no está en el PATH",
    },
    {
      id: "disk",
      status: free >= MIN_FREE_GB ? "ok" : "fail",
      detail: `${free.toFixed(1)} GB libres (mínimo ${MIN_FREE_GB})`,
    },
    {
      id: "workspace",
      status: used >= WORKSPACE_MAX_GB ? "fail" : used >= WORKSPACE_WARN_GB ? "warn" : "ok",
      detail: `${used.toFixed(1)} de ${WORKSPACE_MAX_GB} GB`,
    },
    {
      id: "database",
      status: facts.pendingMigrations === 0 ? "ok" : "fail",
      detail: facts.pendingMigrations === 0 ? "al día" : "ejecuta «vs db migrate»",
    },
  ];
  return { ok: checks.every((c) => c.status !== "fail"), checks };
}
