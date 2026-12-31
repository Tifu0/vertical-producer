import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { assertTransition, CampaignBrief, ReviewPatch, VARIANT } from "@vs/contracts";
import { narrate } from "../audio/tts/narrate.js";
import { batchProblems, briefProblems } from "../batch/check.js";
import { transaction, withDatabase } from "../db.js";
import { withHeavyLock } from "../lock.js";
import { safePath } from "../paths.js";
import { applyPatch } from "../review/patch.js";
import { insertVariant, type StoredVariant, underReview, variantById } from "../review/variants.js";
import { type Render, renderVariant } from "./render.js";

type Print = (line: string) => void;

const briefOf = (root: string, batch: string) =>
  CampaignBrief.parse(
    JSON.parse(readFileSync(safePath(root, `workspace/batches/${batch}/brief.json`), "utf8")),
  );

/** The patch was written about one manifest: with another one, its scene numbers may point somewhere else. */
function assertCurrent(variant: StoredVariant, patch: ReviewPatch): void {
  if (variant.status !== "ready_review")
    throw new Error(`${variant.id} is ${variant.status}: only a variant under review can be corrected`);
  if (variant.version !== patch.base_version || variant.manifestSha256 !== patch.base_manifest_sha256)
    throw new Error(`${variant.id} has changed since the patch was written: run vs review again`);
}

/** Renders the corrected version. The reviewed one is only replaced when the new one passes QA. */
export async function patchVariant(
  root: string,
  raw: unknown,
  render: Render,
  print: Print,
): Promise<boolean> {
  const patch = ReviewPatch.parse(raw);
  const read = () => withDatabase(root, (db) => variantById(db, patch.variant_id));
  const base = read();
  assertCurrent(base, patch);
  for (const { comment_id, question } of patch.unresolved) print(`ask Germán (${comment_id}): ${question}`);
  if (patch.ops.length === 0) return true;

  const manifest = applyPatch(base.manifest, patch.ops);
  const brief = briefOf(root, base.batchId);
  const { variant_id, batch_id, campaign_id, profile_id, version, locale } = manifest;
  const problems = briefProblems(manifest, brief, {
    ...{ variant_id, batch_id, campaign_id, profile_id, version, locale },
  });
  if (!base.manifest.derived_from) {
    const siblings = withDatabase(root, (db) =>
      underReview(db, base.batchId)
        .filter((one) => one.id !== base.id)
        .map((one) => one.manifest),
    );
    const rights = brief.mode === "source_clip" ? brief.source.rights : "own";
    problems.push(...batchProblems([...siblings, manifest], rights));
  }
  if (problems.length > 0) throw new Error(problems.join("\n"));
  const result = await render(root, manifest, brief);
  for (const c of result.report.checks.filter((c) => c.status !== "pass"))
    print(`${c.status} ${c.id}: ${c.measured} (expected ${c.expected})`);
  if (result.report.verdict === "fail") {
    print(`${base.id} stays as it was: the correction does not pass QA`);
    return false;
  }
  withDatabase(root, (db) =>
    transaction(db, () => {
      assertCurrent(variantById(db, base.id), patch);
      assertTransition(VARIANT, base.status, "superseded");
      db.prepare("UPDATE variants SET status = 'superseded' WHERE id = ?").run(base.id);
      insertVariant(db, { slot: base.slot, manifest, ...result, status: "ready_review" });
      db.prepare("UPDATE variants SET framejam_review_id = ? WHERE id = ?").run(patch.review_id, variant_id);
    }),
  );
  // What was asked for and what was done about it: v2 learns from it.
  const folder = `workspace/renders/${variant_id}/v${version}`;
  mkdirSync(safePath(root, folder), { recursive: true });
  writeFileSync(safePath(root, `${folder}/patch.json`), JSON.stringify(patch, null, 2));
  print(`${variant_id}: ${result.mp4}`);
  return true;
}

export async function patch(file: string, root: string, print: Print): Promise<number> {
  const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
  const render: Render = (folder, manifest, brief) => renderVariant(folder, manifest, brief, narrate);
  return (await withHeavyLock(root, () => patchVariant(root, raw, render, print))) ? 0 : 1;
}
