import { mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { heavyLockPath, workspaceDir } from "./paths.js";

const SQLITE_BUSY = 5;

/**
 * One heavy job at a time on the PC. It relies on SQLite's exclusive lock because the system
 * releases it if the process dies; a file with the PID would be left orphaned.
 */
export async function withHeavyLock<T>(root: string, job: () => T | Promise<T>): Promise<T> {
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
