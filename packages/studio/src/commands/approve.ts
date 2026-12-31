import { assertTransition, BATCH, VARIANT } from "@vs/contracts";
import { transaction, withDatabase } from "../db.js";
import { confirmed } from "../review/confirm.js";
import { assertSameVideo, variantById } from "../review/variants.js";
import { repeatedPlot } from "../story/plots.js";

/** The chosen variant wins and the other two are rejected, or nothing changes. An English version replaces nobody. */
export async function approve(
  id: string,
  root: string,
  print: (line: string) => void,
  confirm: (mp4Sha256: string) => Promise<void> = confirmed,
): Promise<number> {
  const variant = withDatabase(root, (db) => variantById(db, id));
  if (variant.status === "winner") {
    print(`${id} was already approved`);
    return 0;
  }
  assertTransition(VARIANT, variant.status, "winner");
  if (variant.report.verdict !== "pass") throw new Error(`${id} has not passed QA`);
  assertSameVideo(root, variant);
  // Another story may have been approved since this one was rendered.
  const repeated = repeatedPlot(root, variant.manifest);
  if (repeated) throw new Error(`the story repeats the premise and the ending of ${repeated}`);
  await confirm(variant.report.mp4_sha256);

  withDatabase(root, (db) =>
    transaction(db, () => {
      // The confirmation can take minutes: a correction may have replaced this version meanwhile.
      assertTransition(VARIANT, variantById(db, id).status, "winner");
      db.prepare("UPDATE variants SET status = 'winner' WHERE id = ?").run(id);
      if (variant.manifest.derived_from) return;
      const batch = db.prepare("SELECT status FROM content_batches WHERE id = ?").get(variant.batchId);
      assertTransition(BATCH, String(batch?.status), "approved");
      db.prepare(
        "UPDATE variants SET status = 'rejected' WHERE batch_id = ? AND status = 'ready_review'",
      ).run(variant.batchId);
      db.prepare("UPDATE content_batches SET status = 'approved', winner_variant_id = ? WHERE id = ?").run(
        ...[id, variant.batchId],
      );
    }),
  );
  print(`${id} is approved`);
  return 0;
}
