import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { assertTransition, BATCH, CampaignBrief, Id, VARIANT, type VariantManifest } from "@vs/contracts";
import { narrate } from "../audio/tts/narrate.js";
import { batchProblems, briefProblems } from "../batch/check.js";
import { localMigrations, migrate, openDatabase } from "../db.js";
import { storedSource } from "../ingest/index.js";
import { withHeavyLock } from "../lock.js";
import { databasePath, safePath } from "../paths.js";
import { readManifest } from "../qa/content.js";
import { batchHistory, type Fractions, planBatches, readUsage } from "../quota.js";
import { manifestProblems, renderVariant } from "./render.js";

type Print = (line: string) => void;
type Render = (
  root: string,
  manifest: VariantManifest,
  brief: CampaignBrief,
) => ReturnType<typeof renderVariant>;

const SLOTS = [1, 2, 3] as const;
/** Between the three variants. Beyond this, the agent is spending quota without knowing what is wrong. */
const MAX_QA_FAILURES = 3;

const folderOf = (id: string) => `workspace/batches/${Id.parse(id)}`;
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const hashOf = (manifest: VariantManifest) =>
  createHash("sha256").update(JSON.stringify(manifest)).digest("hex");
const errorText = (error: unknown) => (error as Error).message;

function openMigrated(root: string): DatabaseSync {
  const db = openDatabase(databasePath(root));
  migrate(db, localMigrations());
  return db;
}

function withDatabase<T>(root: string, job: (db: DatabaseSync) => T): T {
  const db = openMigrated(root);
  try {
    return job(db);
  } finally {
    db.close();
  }
}

/** What the batch comes from, outside the brief. A story comes from nothing else. */
function sourceRef(brief: CampaignBrief): string | null {
  if (brief.mode === "story") return null;
  return brief.mode === "source_clip" ? brief.source.ref : brief.product.ref;
}

/** Opens a batch: from here on, the quota that is spent belongs to it. */
export function startBatch(root: string, briefPath: string, usage: () => Fractions, print: Print): string {
  const brief = CampaignBrief.parse(readJson(briefPath));
  if (brief.mode === "zero_source" && new Set(brief.allowed_archetypes).size < 2)
    throw new Error("allowed_archetypes: the three variants need at least two archetypes");
  const before = usage();
  const day = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  const id = `bat_${day}_${randomBytes(3).toString("hex")}`;
  withDatabase(root, (db) => {
    if (planBatches(before, batchHistory(db)) === 0)
      throw new Error("there is not enough quota for a batch: see vs quota --plan");
    db.prepare(
      `INSERT OR IGNORE INTO profiles(id, name, brand_kit_json, voice_config_json, audio_policy_json)
       VALUES (?, ?, '{}', '{}', '{}')`,
    ).run(brief.profile_id, brief.profile_id);
    db.prepare(
      `INSERT INTO campaigns(id, profile_id, mode, objective, title, brief_json, attribution_code)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET profile_id = excluded.profile_id, mode = excluded.mode,
         objective = excluded.objective, title = excluded.title, brief_json = excluded.brief_json,
         attribution_code = excluded.attribution_code`,
    ).run(
      ...[brief.campaign_id, brief.profile_id, brief.mode, brief.objective, brief.title],
      ...[JSON.stringify(brief), brief.attribution_code],
    );
    db.prepare(
      "INSERT INTO content_batches(id, campaign_id, source_ref, quota_json) VALUES (?, ?, ?, ?)",
    ).run(id, brief.campaign_id, sourceRef(brief), JSON.stringify({ before }));
  });
  const folder = folderOf(id);
  mkdirSync(safePath(root, folder), { recursive: true });
  writeFileSync(safePath(root, `${folder}/brief.json`), JSON.stringify(brief, null, 2));
  print(id);
  for (const slot of SLOTS) print(`${folder}/${slot}.json with variant_id ${variantId(id, slot)}`);
  return id;
}

/** Fixed by the batch, so that a manifest copied from another one cannot overwrite its video. */
const variantId = (batch: string, slot: number) => `var_${batch.slice(4)}_${slot}`;

/** The clips must come from the video of the brief, with the rights that the brief declares. */
function sourceProblems(root: string, manifest: VariantManifest, brief: CampaignBrief): string[] {
  if (brief.mode !== "source_clip") return [];
  const { ref, rights } = brief.source;
  const used = new Set(manifest.scenes.flatMap((s) => (s.renderer === "clip" ? [s.source_sha256] : [])));
  if (used.size === 0) return ["there is no section of the video"];
  return [...used].flatMap((sha256) => {
    const source = storedSource(root, sha256);
    if (source.url !== ref && source.file !== resolve(ref))
      return [`${sha256.slice(0, 12)} is not the video of the brief`];
    return source.rights === rights
      ? []
      : [`the video was ingested with rights ${source.rights} and the brief says ${rights}`];
  });
}

function readBatch(root: string, id: string) {
  const folder = folderOf(id);
  const path = safePath(root, `${folder}/brief.json`);
  if (!existsSync(path)) throw new Error(`unknown batch: ${id}`);
  const brief = CampaignBrief.parse(readJson(path));
  const { campaign_id, profile_id } = brief;
  const problems: string[] = [];
  const manifests = SLOTS.flatMap((slot) => {
    try {
      const manifest = readManifest(readJson(safePath(root, `${folder}/${slot}.json`)));
      const ids = { variant_id: variantId(id, slot), batch_id: id, campaign_id, profile_id };
      const found = [
        ...briefProblems(manifest, brief, ids),
        ...sourceProblems(root, manifest, brief),
        ...manifestProblems(root, manifest, brief),
      ];
      problems.push(...found.map((problem) => `${slot}: ${problem}`));
      return [manifest];
    } catch (error) {
      problems.push(`${slot}: ${errorText(error)}`);
      return [];
    }
  });
  if (manifests.length === SLOTS.length)
    problems.push(...batchProblems(manifests, brief.mode === "source_clip" ? brief.source.rights : "own"));
  return { brief, manifests, problems };
}

/** Everything that can be known to be wrong without spending minutes on rendering. */
export const validateBatch = (root: string, id: string): string[] => readBatch(root, id).problems;

type Row = { status: string; manifest_sha256: string };
const rowOf = (db: DatabaseSync, id: string) =>
  db.prepare("SELECT status, manifest_sha256 FROM variants WHERE id = ?").get(id) as Row | undefined;

function assertGenerating(db: DatabaseSync, id: string): void {
  const status = String(db.prepare("SELECT status FROM content_batches WHERE id = ?").get(id)?.status);
  if (status !== "generating") throw new Error(`${id} is ${status}: its variants no longer change here`);
}

function assertFewFailures(db: DatabaseSync, id: string): void {
  const row = db.prepare("SELECT sum(qa_failures) AS n FROM variants WHERE batch_id = ?").get(id);
  if (Number(row?.n) >= MAX_QA_FAILURES)
    throw new Error(`${id} stops after ${MAX_QA_FAILURES} QA failures: tell Germán what fails`);
}

function saveResult(
  db: DatabaseSync,
  slot: number,
  manifest: VariantManifest,
  { mp4, report }: Awaited<ReturnType<Render>>,
): void {
  const status = report.verdict === "pass" ? "ready_review" : "qa_failed";
  const old = rowOf(db, manifest.variant_id);
  if (old) assertTransition(VARIANT, old.status, "draft");
  assertTransition(VARIANT, "draft", status);
  const clip = manifest.scenes.find((s) => s.renderer === "clip");
  if (clip)
    db.prepare("UPDATE content_batches SET source_sha256 = ? WHERE id = ?").run(
      clip.source_sha256,
      manifest.batch_id,
    );
  db.prepare(
    `INSERT INTO variants(id, batch_id, variant_slot, version, visual_archetype, hook_strategy, manifest_json,
       manifest_sha256, mp4_path, mp4_sha256, duration_sec, ai_facts_json, disclosure_json, qa_report_json,
       status, qa_failures)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET visual_archetype = excluded.visual_archetype,
       hook_strategy = excluded.hook_strategy, manifest_json = excluded.manifest_json,
       manifest_sha256 = excluded.manifest_sha256, mp4_path = excluded.mp4_path, mp4_sha256 = excluded.mp4_sha256,
       duration_sec = excluded.duration_sec, ai_facts_json = excluded.ai_facts_json,
       disclosure_json = excluded.disclosure_json, qa_report_json = excluded.qa_report_json,
       status = excluded.status, qa_failures = qa_failures + excluded.qa_failures`,
  ).run(
    ...[manifest.variant_id, manifest.batch_id, slot, manifest.version, manifest.visual_archetype],
    ...[manifest.hook_strategy, JSON.stringify(manifest), hashOf(manifest), mp4, report.mp4_sha256],
    manifest.scenes.reduce((sum, s) => sum + s.duration_sec, 0),
    ...[JSON.stringify(manifest.compliance.ai_facts), JSON.stringify(manifest.compliance.disclosure)],
    ...[JSON.stringify(report), status, status === "qa_failed" ? 1 : 0],
  );
}

/** Renders what is missing or has changed. Returns whether the three variants pass QA. */
export async function renderBatch(root: string, id: string, render: Render, print: Print): Promise<boolean> {
  const { brief, manifests, problems } = readBatch(root, id);
  if (problems.length > 0) throw new Error(problems.join("\n"));
  // One connection for the whole batch: opening and closing it takes about 0.3 s on Windows.
  const db = openMigrated(root);
  try {
    return await renderPending(root, db, { id, brief, manifests }, render, print);
  } finally {
    db.close();
  }
}

type Batch = { id: string; brief: CampaignBrief; manifests: VariantManifest[] };

async function renderPending(
  root: string,
  db: DatabaseSync,
  { id, brief, manifests }: Batch,
  render: Render,
  print: Print,
): Promise<boolean> {
  assertGenerating(db, id);
  let passed = 0;
  for (const [i, manifest] of manifests.entries()) {
    const slot = i + 1;
    assertFewFailures(db, id);
    const old = rowOf(db, manifest.variant_id);
    if (old?.manifest_sha256 === hashOf(manifest)) {
      if (old.status === "ready_review") passed++;
      else print(`${slot}: failed QA and its manifest has not changed`);
      continue;
    }
    let result: Awaited<ReturnType<Render>>;
    try {
      result = await render(root, manifest, brief);
    } catch (error) {
      print(`${slot}: ${errorText(error)}`);
      continue;
    }
    saveResult(db, slot, manifest, result);
    if (result.report.verdict === "pass") passed++;
    print(`${slot}: ${result.report.verdict} ${result.mp4}`);
    for (const c of result.report.checks.filter((c) => c.status !== "pass"))
      print(`${slot}: ${c.status} ${c.id}: ${c.measured} (expected ${c.expected})`);
  }
  assertFewFailures(db, id);
  return passed === SLOTS.length;
}

/** Hands the three variants over for review and writes down what the batch cost. */
export function finishBatch(root: string, id: string, usage: () => Fractions, print: Print): void {
  const { manifests, problems } = readBatch(root, id);
  if (problems.length > 0) throw new Error(problems.join("\n"));
  withDatabase(root, (db) => {
    assertGenerating(db, id);
    const pending = manifests.flatMap((manifest, i) => {
      const row = rowOf(db, manifest.variant_id);
      return row?.status === "ready_review" && row.manifest_sha256 === hashOf(manifest) ? [] : [i + 1];
    });
    if (pending.length > 0) throw new Error(`not rendered with QA passed: ${pending.join(", ")}`);
    assertTransition(BATCH, "generating", "in_review");
    db.prepare("UPDATE content_batches SET status = 'in_review' WHERE id = ?").run(id);
    try {
      const after = JSON.stringify(usage());
      db.prepare(
        "UPDATE content_batches SET quota_json = json_set(quota_json, '$.after', json(?)) WHERE id = ?",
      ).run(after, id);
    } catch (error) {
      print(`warn  the quota used was not written down: ${errorText(error)}`);
    }
  });
  print(`${id} is ready for review`);
}

const ACTIONS = ["start", "validate", "render", "finish"] as const;

/** `null` if the arguments are not valid. */
export function parseBatch(args: readonly string[]) {
  const action = ACTIONS.find((name) => name === args[0]);
  return action && args[1] && args.length === 2 ? { action, target: args[1] } : null;
}

export async function batch(
  { action, target }: NonNullable<ReturnType<typeof parseBatch>>,
  root: string,
  print: Print,
): Promise<number> {
  if (action === "start") startBatch(root, target, readUsage, print);
  if (action === "finish") finishBatch(root, target, readUsage, print);
  if (action === "validate") {
    const problems = validateBatch(root, target);
    for (const problem of problems) print(problem);
    if (problems.length > 0) return 1;
    print(`${target}: the three variants are valid`);
  }
  if (action === "render") {
    const render: Render = (folder, manifest, brief) => renderVariant(folder, manifest, brief, narrate);
    return (await withHeavyLock(root, () => renderBatch(root, target, render, print))) ? 0 : 1;
  }
  return 0;
}
