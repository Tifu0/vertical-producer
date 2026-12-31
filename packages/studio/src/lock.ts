import { existsSync, mkdirSync, statfsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { heavyLockPath, workspaceDir } from "./paths.js";

const SQLITE_BUSY = 5;
const GB = 1024 ** 3;
export const MIN_FREE_GB = 10;

export function freeDiskBytes(root: string): number {
  const disk = statfsSync(root);
  return disk.bavail * disk.bsize;
}

/** Heavy commands refuse to start before filling the laptop's disk. */
export function assertFreeDisk(root: string, freeBytes = freeDiskBytes(root)): void {
  const free = freeBytes / GB;
  if (free < MIN_FREE_GB)
    throw new Error(`only ${free.toFixed(1)} GB free on disk (minimum ${MIN_FREE_GB} GB free)`);
}

/** Non-destructive check: never creates workspace/ or the lock database. */
export function isLockHeld(root: string): boolean {
  const path = heavyLockPath(root);
  if (!existsSync(path)) return false;
  const db = new DatabaseSync(path);
  try {
    db.exec("BEGIN EXCLUSIVE");
    db.exec("ROLLBACK");
    return false;
  } catch (error) {
    if ((error as { errcode?: number }).errcode === SQLITE_BUSY) return true;
    throw error;
  } finally {
    db.close();
  }
}

/**
 * One heavy job at a time on the PC. It relies on SQLite's exclusive lock because the system
 * releases it if the process dies; a file with the PID would be left orphaned.
 */
export async function withHeavyLock<T>(root: string, job: () => T | Promise<T>): Promise<T> {
  assertFreeDisk(root);
  mkdirSync(workspaceDir(root), { recursive: true });
  const db = new DatabaseSync(heavyLockPath(root));
  try {
    db.exec("BEGIN EXCLUSIVE");
  } catch (error) {
    db.close();
    if ((error as { errcode?: number }).errcode !== SQLITE_BUSY) throw error;
    throw new Error("another heavy job is running; wait for it to finish");
  }
  try {
    return await job();
  } finally {
    db.close();
  }
}
