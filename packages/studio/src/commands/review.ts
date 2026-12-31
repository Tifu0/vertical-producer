import { writeFileSync } from "node:fs";
import { Id } from "@vs/contracts";
import { withDatabase } from "../db.js";
import { safePath } from "../paths.js";
import { comparePage } from "../review/compare.js";
import { assertSameVideo, underReview } from "../review/variants.js";

/** Leaves the comparison page of a batch and prints what a `ReviewPatch` needs to know about each variant. */
export async function review(batch: string, root: string, print: (line: string) => void): Promise<number> {
  const page = `workspace/batches/${Id.parse(batch)}/batch_compare.html`;
  const variants = withDatabase(root, (db) => {
    const found = db
      .prepare(
        "SELECT b.status, c.title FROM content_batches b JOIN campaigns c ON c.id = b.campaign_id WHERE b.id = ?",
      )
      .get(batch);
    if (found?.status !== "in_review")
      throw new Error(`${batch} is ${found?.status ?? "unknown"}: only a finished batch can be reviewed`);
    return { title: String(found.title), list: underReview(db, batch) };
  });
  for (const variant of variants.list) assertSameVideo(root, variant);
  const candidates = variants.list.map(({ manifest, report, mp4 }) => ({
    ...{ manifest, report, src: `../../${mp4.slice("workspace/".length)}` },
  }));
  writeFileSync(safePath(root, page), comparePage(variants.title, candidates));
  print(page);
  for (const { id, version, manifestSha256, mp4, manifest } of variants.list) {
    let at = 0;
    // A pin comes with its second; a patch needs the scene.
    const scenes = manifest.scenes.map((scene, i) => {
      const from = at;
      at += scene.duration_sec;
      return `${i} ${scene.id} ${from.toFixed(1)}-${at.toFixed(1)}`;
    });
    print(JSON.stringify({ variant_id: id, version, manifest_sha256: manifestSha256, mp4, scenes }));
  }
  return 0;
}
