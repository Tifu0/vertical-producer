import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { QAReport, VariantManifest } from "@vs/contracts";
import { safePath } from "../paths.js";

const COLUMNS =
  "id, batch_id, variant_slot, version, status, manifest_json, manifest_sha256, mp4_path, qa_report_json";

export const hashOf = (manifest: VariantManifest) =>
  createHash("sha256").update(JSON.stringify(manifest)).digest("hex");

export type StoredVariant = {
  id: string;
  batchId: string;
  slot: number;
  version: number;
  status: string;
  manifest: VariantManifest;
  manifestSha256: string;
  mp4: string;
  report: QAReport;
};

function toVariant(row: Record<string, unknown>): StoredVariant {
  return {
    id: String(row.id),
    batchId: String(row.batch_id),
    slot: Number(row.variant_slot),
    version: Number(row.version),
    status: String(row.status),
    // Parsed with the whole contract: a row edited by hand cannot lose a required AI label.
    manifest: VariantManifest.parse(JSON.parse(String(row.manifest_json))),
    manifestSha256: String(row.manifest_sha256),
    mp4: String(row.mp4_path),
    report: QAReport.parse(JSON.parse(String(row.qa_report_json))),
  };
}

/** The version of each slot that is waiting for Germán, in the original language. */
export function underReview(db: DatabaseSync, batch: string): StoredVariant[] {
  return db
    .prepare(
      `SELECT ${COLUMNS} FROM variants
       WHERE batch_id = ? AND status = 'ready_review' AND derived_from IS NULL ORDER BY variant_slot`,
    )
    .all(batch)
    .map(toVariant);
}

/** Held derived (English) versions waiting for Germán on an already approved batch. */
export function heldReview(db: DatabaseSync, batch: string): StoredVariant[] {
  return db
    .prepare(
      `SELECT ${COLUMNS} FROM variants
       WHERE batch_id = ? AND status = 'ready_review' AND derived_from IS NOT NULL ORDER BY variant_slot`,
    )
    .all(batch)
    .map(toVariant);
}

export function variantById(db: DatabaseSync, id: string): StoredVariant {
  const row = db.prepare(`SELECT ${COLUMNS} FROM variants WHERE id = ?`).get(id);
  if (!row) throw new Error(`unknown variant: ${id}`);
  return toVariant(row);
}

type Rendered = {
  slot: number;
  manifest: VariantManifest;
  mp4: string;
  report: QAReport;
  status: "ready_review" | "qa_failed" | "winner";
};

/** While its batch is generating, a variant is corrected in its own row; that is what the conflict is for. */
export function insertVariant(db: DatabaseSync, { slot, manifest, mp4, report, status }: Rendered): void {
  db.prepare(
    `INSERT INTO variants(id, batch_id, variant_slot, version, locale, derived_from, visual_archetype,
       hook_strategy, manifest_json, manifest_sha256, mp4_path, mp4_sha256, duration_sec, ai_facts_json,
       disclosure_json, qa_report_json, status, qa_failures)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET visual_archetype = excluded.visual_archetype,
       hook_strategy = excluded.hook_strategy, manifest_json = excluded.manifest_json,
       manifest_sha256 = excluded.manifest_sha256, mp4_path = excluded.mp4_path, mp4_sha256 = excluded.mp4_sha256,
       duration_sec = excluded.duration_sec, ai_facts_json = excluded.ai_facts_json,
       disclosure_json = excluded.disclosure_json, qa_report_json = excluded.qa_report_json,
       status = excluded.status, qa_failures = qa_failures + excluded.qa_failures`,
  ).run(
    ...[manifest.variant_id, manifest.batch_id, slot, manifest.version, manifest.locale],
    ...[manifest.derived_from, manifest.visual_archetype, manifest.hook_strategy],
    ...[JSON.stringify(manifest), hashOf(manifest), mp4, report.mp4_sha256],
    manifest.scenes.reduce((sum, s) => sum + s.duration_sec, 0),
    ...[JSON.stringify(manifest.compliance.ai_facts), JSON.stringify(manifest.compliance.disclosure)],
    ...[JSON.stringify(report), status, status === "qa_failed" ? 1 : 0],
  );
}

/** What was checked must be what is seen: the file on disk is the one that passed QA. */
export function assertSameVideo(root: string, { id, mp4, report }: StoredVariant): void {
  const file = safePath(root, mp4);
  if (!existsSync(file)) throw new Error(`${id}: ${mp4} is missing`);
  if (createHash("sha256").update(readFileSync(file)).digest("hex") !== report.mp4_sha256)
    throw new Error(`${id}: ${mp4} is not the video that passed QA`);
}
