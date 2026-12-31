import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { QAReport, VariantManifest } from "@vs/contracts";
import { safePath } from "../paths.js";

const COLUMNS = "id, batch_id, variant_slot, version, status, manifest_json, manifest_sha256, mp4_path";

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
      `SELECT ${COLUMNS}, qa_report_json FROM variants
       WHERE batch_id = ? AND status = 'ready_review' AND derived_from IS NULL ORDER BY variant_slot`,
    )
    .all(batch)
    .map(toVariant);
}

/** What was checked must be what is seen: the file on disk is the one that passed QA. */
export function assertSameVideo(root: string, { id, mp4, report }: StoredVariant): void {
  const file = safePath(root, mp4);
  if (!existsSync(file)) throw new Error(`${id}: ${mp4} is missing`);
  if (createHash("sha256").update(readFileSync(file)).digest("hex") !== report.mp4_sha256)
    throw new Error(`${id}: ${mp4} is not the video that passed QA`);
}
