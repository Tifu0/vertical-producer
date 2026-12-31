import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { QA_CHECKS, type QAReport, type VariantManifest } from "@vs/contracts";
import { brief as clipBrief, manifest } from "../../../contracts/test/fixtures.js";
import { finishBatch, renderBatch, startBatch } from "../../src/commands/batch.js";

const REPO = join(import.meta.dirname, "../../../..");
const HOOKS = ["pain_point", "question", "mistake"];
const usage = () => ({ "gemini-weekly": 0.9, "gemini-5h": 0.9 });

export const newRoot = () => {
  const root = mkdtempSync(join(tmpdir(), "vs-review-"));
  for (const dir of ["compositions", "assets"]) cpSync(join(REPO, dir), join(root, dir), { recursive: true });
  return root;
};

/** Stands for the render: writes a file that is not a video, with a complete report about it. */
export const fakeRender =
  (verdict: "pass" | "fail" = "pass", rendered: VariantManifest[] = []) =>
  async (root: string, raw: unknown) => {
    const m = raw as VariantManifest;
    rendered.push(m);
    const mp4 = `workspace/renders/${m.variant_id}/v${m.version}/master.mp4`;
    const data = `${m.variant_id} ${m.version}`.padEnd(1000);
    mkdirSync(dirname(join(root, mp4)), { recursive: true });
    writeFileSync(join(root, mp4), data);
    const report: QAReport = {
      ...{ schema_version: "1.0", variant_id: m.variant_id, version: m.version },
      ...{ mp4_sha256: createHash("sha256").update(data).digest("hex"), ffmpeg_version: "x" },
      created_at: new Date().toISOString(),
      checks: QA_CHECKS.map((id) => ({
        ...{ id, measured: id === "visual_pace" ? "4.2 s" : true, expected: "", at_sec: null },
        status: id === "visual_pace" ? "warn" : id === "silence" ? verdict : "pass",
      })),
      ...{ verdict, contact_sheet: "x.jpg" },
    };
    return { mp4, report };
  };

/** A batch in review, with its three variants. */
export async function reviewBatch(root: string, edit: (m: any, i: number) => void = () => {}) {
  const { source: _, ...base } = clipBrief();
  const file = join(root, "brief.json");
  const brief = {
    ...base,
    ...{ mode: "zero_source", objective: "app_promo", product: { kind: "topic", ref: "an app" } },
    allowed_archetypes: ["app_demo", "broll_kinetic"],
    allowed_claims: [{ id: "claim_gratis", text: "Es gratis", evidence: "README.md" }],
    duration_sec: { min: 5, max: 20 },
  };
  writeFileSync(file, JSON.stringify(brief));
  const batch = startBatch(root, file, usage, () => {});
  const ids = HOOKS.map((hook, i) => {
    const m = manifest();
    const variant_id = `var_${batch.slice(4)}_${i + 1}`;
    Object.assign(m, { variant_id, batch_id: batch, campaign_id: "camp_a11", profile_id: "prof_a11" });
    Object.assign(m, { hook_strategy: hook, visual_archetype: i === 0 ? "app_demo" : "broll_kinetic" });
    m.audio.music_track = null;
    Object.assign(m.scenes[0], { caption_text: `Gancho ${hook}`, duration_sec: 6 });
    m.scenes.push({ ...m.scenes[0], id: "sc_end", caption_text: "Fin", tts_spoken_text: "Fin." });
    edit(m, i);
    writeFileSync(join(root, "workspace/batches", batch, `${i + 1}.json`), JSON.stringify(m));
    return variant_id;
  });
  await renderBatch(root, batch, fakeRender(), () => {});
  finishBatch(root, batch, usage, () => {});
  return { batch, ids };
}
