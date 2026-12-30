import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { localMigrations, migrate, openDatabase } from "../src/db.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "vs-db-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test("migra una base nueva y repetirlo no cambia nada", () => {
  const db = openDatabase(join(dir, "studio.db"));
  expect(migrate(db, localMigrations())).toBe(1);
  expect(migrate(db, localMigrations())).toBe(0);
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all();
  expect(tables.map((t) => t.name)).toEqual(["campaigns", "content_batches", "profiles", "variants"]);
  db.close();
});

test("las claves foráneas están activas en cada conexión", () => {
  const path = join(dir, "studio.db");
  const first = openDatabase(path);
  migrate(first, localMigrations());
  first.close();
  const db = openDatabase(path);
  expect(() =>
    db.exec(
      "INSERT INTO campaigns(id,profile_id,mode,objective,title,brief_json) VALUES('c','nadie','zero_source','app_promo','t','{}')",
    ),
  ).toThrow(/FOREIGN KEY/);
  db.close();
});

test("una migración que falla no deja cambios a medias", () => {
  const bad = join(dir, "0001_bad.sql");
  writeFileSync(bad, "CREATE TABLE a(x) STRICT; CREATE TABLE b(x INTEGER) STRICT;");
  const db = openDatabase(join(dir, "studio.db"));
  expect(() => migrate(db, [bad])).toThrow();
  expect(db.prepare("SELECT count(*) AS n FROM sqlite_master").get()?.n).toBe(0);
  expect(db.prepare("PRAGMA user_version").get()?.user_version).toBe(0);
  db.close();
});

test("rechaza una base creada por una versión más nueva", () => {
  const db = openDatabase(join(dir, "studio.db"));
  db.exec("PRAGMA user_version = 99");
  expect(() => migrate(db, localMigrations())).toThrow(/más nueva/);
  db.close();
});
