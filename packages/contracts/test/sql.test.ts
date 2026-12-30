import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, test } from "vitest";
import { CLAIM_JOB_SQL } from "../src/index.js";

const open = (name: "local" | "cloud") => {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL(`../migrations/${name}/0001_init.sql`, import.meta.url), "utf8"));
  return db;
};

describe("base local", () => {
  let db: DatabaseSync;
  const addVariant = (id: string, slot: number, status: string, qa = "'{}'") =>
    db.exec(
      `INSERT INTO variants(id,batch_id,variant_slot,visual_archetype,hook_strategy,manifest_json,manifest_sha256,disclosure_json,status,mp4_sha256,qa_report_json)
     VALUES('${id}','b',${slot},'a','h','{}','s','{}','${status}','x',${qa})`,
    );

  beforeEach(() => {
    db = open("local");
    db.exec(`
      INSERT INTO profiles(id,name,brand_kit_json,voice_config_json,audio_policy_json) VALUES('p','n','{}','{}','{}');
      INSERT INTO campaigns(id,profile_id,mode,objective,title,brief_json) VALUES('c','p','zero_source','app_promo','t','{}');
      INSERT INTO content_batches(id,campaign_id) VALUES('b','c');`);
  });

  test("solo hay una ganadora por idioma", () => {
    addVariant("v1", 1, "winner");
    expect(() => addVariant("v2", 2, "winner")).toThrow(/UNIQUE/);
  });

  test("aprobar exige ganadora", () => {
    expect(() => db.exec("UPDATE content_batches SET status='approved'")).toThrow(/CHECK/);
    addVariant("v1", 1, "winner");
    db.exec("UPDATE content_batches SET status='approved', winner_variant_id='v1'");
  });

  test("nada llega a revisión sin QA", () => {
    expect(() => addVariant("v1", 1, "ready_review", "NULL")).toThrow(/CHECK/);
  });
});

describe("cola en la nube", () => {
  let db: DatabaseSync;
  const claim = (owner: string, now: string) =>
    db
      .prepare(CLAIM_JOB_SQL)
      .all({ owner, now, lease_until: now.replace(":00Z", ":05Z"), executor: "cloud" });

  beforeEach(() => {
    db = open("cloud");
    db.exec(`
      INSERT INTO social_accounts(id,profile_id,platform,locale,publish_mode,handle,external_account_id) VALUES('a','p','instagram','es','official_api','@x','1');
      INSERT INTO publish_jobs(id,variant_id,social_account_id,idempotency_key,executor,scheduled_at,payload_json,creative_tags_json,next_attempt_at)
      VALUES('j','v1','a','a:v1','cloud','2026-01-02T00:00:00Z','{}','{}','2026-01-02T00:00:00Z');`);
  });

  test("dos ejecutores no reclaman el mismo trabajo", () => {
    expect(claim("w1", "2026-01-02T00:00:00Z")).toHaveLength(1);
    expect(claim("w2", "2026-01-02T00:00:00Z")).toHaveLength(0);
  });

  test("un bloqueo caducado se recupera y uno futuro no se adelanta", () => {
    expect(claim("w1", "2026-01-01T00:00:00Z")).toHaveLength(0);
    claim("w1", "2026-01-02T00:00:00Z");
    expect(claim("w2", "2026-01-02T01:00:00Z")).toHaveLength(1);
  });

  test("la clave de idempotencia impide duplicados", () => {
    expect(() =>
      db.exec(`INSERT INTO publish_jobs(id,variant_id,social_account_id,idempotency_key,executor,scheduled_at,payload_json,creative_tags_json,next_attempt_at)
      VALUES('k','v1','a','a:v1','cloud','2026','{}','{}','2026')`),
    ).toThrow(/UNIQUE/);
  });
});
