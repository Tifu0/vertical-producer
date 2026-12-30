import { mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { heavyLockPath, workspaceDir } from "./paths.js";

const SQLITE_BUSY = 5;

/**
 * Un solo trabajo pesado a la vez en el PC. Se apoya en el bloqueo exclusivo de SQLite porque el
 * sistema lo suelta si el proceso muere; un archivo con el PID se quedaría huérfano.
 */
export async function withHeavyLock<T>(root: string, job: () => T | Promise<T>): Promise<T> {
  mkdirSync(workspaceDir(root), { recursive: true });
  const db = new DatabaseSync(heavyLockPath(root));
  try {
    db.exec("BEGIN EXCLUSIVE");
  } catch (error) {
    db.close();
    if ((error as { errcode?: number }).errcode !== SQLITE_BUSY) throw error;
    throw new Error("hay otro trabajo pesado en marcha; espera a que termine");
  }
  try {
    return await job();
  } finally {
    db.close();
  }
}
