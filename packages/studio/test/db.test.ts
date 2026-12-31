import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { migrate, migrations, openDatabase } from "../src/db.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "vs-db-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test("migrates a new database and repeating it changes nothing", () => {
  const db = openDatabase(join(dir, "studio.db"));
  expect(migrate(db, migrations("local"))).toBe(3);
  expect(migrate(db, migrations("local"))).toBe(0);
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all();
  expect(tables.map((t) => t.name)).toEqual(["campaigns", "content_batches", "profiles", "variants"]);
  db.close();
});

test("foreign keys are active on every connection", () => {
  const path = join(dir, "studio.db");
  const first = openDatabase(path);
  migrate(first, migrations("local"));
  first.close();
  const db = openDatabase(path);
  expect(() =>
    db.exec(
      "INSERT INTO campaigns(id,profile_id,mode,objective,title,brief_json) VALUES('c','nobody','zero_source','app_promo','t','{}')",
    ),
  ).toThrow(/FOREIGN KEY/);
  db.close();
});

test("a failing migration leaves no partial changes", () => {
  const bad = join(dir, "0001_bad.sql");
  writeFileSync(bad, "CREATE TABLE a(x) STRICT; CREATE TABLE b(x INTEGER) STRICT;");
  const db = openDatabase(join(dir, "studio.db"));
  expect(() => migrate(db, [bad])).toThrow();
  expect(db.prepare("SELECT count(*) AS n FROM sqlite_master").get()?.n).toBe(0);
  expect(db.prepare("PRAGMA user_version").get()?.user_version).toBe(0);
  db.close();
});

test("rejects a database created by a newer version", () => {
  const db = openDatabase(join(dir, "studio.db"));
  db.exec("PRAGMA user_version = 99");
  expect(() => migrate(db, migrations("local"))).toThrow(/newer/);
  db.close();
});
