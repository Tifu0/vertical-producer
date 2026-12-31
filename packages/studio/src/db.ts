import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { databasePath } from "./paths.js";

export function openDatabase(path: string): DatabaseSync {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  // SQLite disables foreign keys on every new connection.
  db.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
  return db;
}

/** `cloud` holds the accounts and the queue, which may also live in a file of this PC. */
export function migrations(name: "local" | "cloud"): string[] {
  const dir = dirname(fileURLToPath(import.meta.resolve(`@vs/contracts/migrations/${name}/0001_init.sql`)));
  return readdirSync(dir)
    .filter((f) => /^\d{4}_.+\.sql$/.test(f))
    .sort()
    .map((f) => join(dir, f));
}

export function schemaVersion(db: DatabaseSync): number {
  return Number(db.prepare("PRAGMA user_version").get()?.user_version);
}

/** Applies the pending migrations in a single transaction. Returns how many. */
export function migrate(db: DatabaseSync, files: readonly string[]): number {
  return transaction(db, () => {
    const current = schemaVersion(db);
    if (current > files.length) throw new Error("the database belongs to a newer version of vs");
    const pending = files.slice(current);
    for (const file of pending) db.exec(readFileSync(file, "utf8"));
    db.exec(`PRAGMA user_version = ${files.length}`);
    return pending.length;
  });
}

/** Opens the database of this folder up to date and closes it at the end. */
export function withDatabase<T>(root: string, job: (db: DatabaseSync) => T): T {
  const db = openMigrated(root);
  try {
    return job(db);
  } finally {
    db.close();
  }
}

export function openMigrated(root: string): DatabaseSync {
  const db = openDatabase(databasePath(root));
  migrate(db, migrations("local"));
  return db;
}

/** Everything or nothing. */
export function transaction<T>(db: DatabaseSync, job: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = job();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
