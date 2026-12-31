import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { ReviewPatch, VariantManifest } from "@vs/contracts";
import { afterEach, beforeEach, expect, test } from "vitest";
import { patchVariant } from "../../src/commands/patch.js";
import { withDatabase } from "../../src/db.js";
import { compileScene, type HyperframesScene } from "../../src/render/compile.js";
import { sceneKey } from "../../src/render/scene-cache.js";
import { variantById } from "../../src/review/variants.js";
import { fakeRender, newRoot, reviewBatch } from "./fixture.js";

let root: string;
let base: ReturnType<typeof variantById>;
let lines: string[];
const print = (line: string) => lines.push(line);
const read = (id: string) => withDatabase(root, (db) => variantById(db, id));
beforeEach(async () => {
  root = newRoot();
  lines = [];
  const { ids } = await reviewBatch(root);
  base = read(ids[0] ?? "");
});
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

const replace = (path: string, value: string | number) => ({
  ...{ op: "replace" as const, path, value, comment_id: "c_1" },
});
const patch = (ops: ReviewPatch["ops"], extra: object = {}) => ({
  ...{ schema_version: "1.0", review_id: "rev_1", variant_id: base.id, base_version: 1 },
  ...{ base_manifest_sha256: base.manifestSha256, ops, ...extra },
});
const apply = (raw: object, render = fakeRender()) => patchVariant(root, raw, render, print);

test("a corrected text makes a new version and only changes the picture of its scene", async () => {
  expect(await apply(patch([replace("/scenes/1/caption_text", "Adiós")]))).toBe(true);
  const next = read(`${base.id}_v2`);
  expect(next).toMatchObject({ version: 2, status: "ready_review", slot: base.slot });
  expect(next.manifest.compliance).toEqual(base.manifest.compliance);
  expect(read(base.id).status).toBe("superseded");
  expect(existsSync(join(root, `workspace/renders/${next.id}/v2/patch.json`))).toBe(true);
  const keys = (manifest: VariantManifest) =>
    manifest.scenes.map((scene) => sceneKey(compileScene(root, scene as HyperframesScene, 30)));
  const [before, after] = [keys(base.manifest), keys(next.manifest)];
  expect(after[0]).toBe(before[0]);
  expect(after[1]).not.toBe(before[1]);
});

test("a second correction starts from the new version", async () => {
  await apply(patch([replace("/scenes/1/caption_text", "Adiós")]));
  base = read(`${base.id}_v2`);
  await apply(patch([replace("/scenes/1/caption_text", "Hasta luego")], { base_version: 2 }));
  const last = read(base.id.replace("_v2", "_v3"));
  expect(last).toMatchObject({ version: 3, status: "ready_review" });
});

test("scenes and optional fields can be added and removed, in order", async () => {
  const extra = { ...base.manifest.scenes[1], id: "sc_extra" };
  const ops = [
    { op: "add" as const, path: "/scenes/-", value: extra as never, comment_id: "c_1" },
    { op: "remove" as const, path: "/scenes/1", comment_id: "c_2" },
    replace("/scenes/0/template_vars/allow_static", true as never),
  ];
  await apply(patch(ops));
  expect(read(`${base.id}_v2`).manifest.scenes.map(({ id }) => id)).toEqual(["sc_hook", "sc_extra"]);
});

test("nothing is rendered for a patch about another version, or that breaks the video", async () => {
  const rendered: VariantManifest[] = [];
  const attempt = (raw: object) => apply(raw, fakeRender("pass", rendered));
  const text = [replace("/scenes/1/caption_text", "Adiós")];
  await expect(attempt(patch(text, { base_manifest_sha256: "b".repeat(64) }))).rejects.toThrow(/changed/);
  await expect(attempt(patch(text, { base_version: 2 }))).rejects.toThrow(/changed/);
  await expect(attempt(patch([replace("/compliance/disclosure/tiktok", 0)]))).rejects.toThrow(
    /cannot be edited/,
  );
  await expect(attempt(patch([replace("/scenes/0/duration_sec", 60)]))).rejects.toThrow(/66\.0 s/);
  await expect(attempt(patch([replace("/scenes/9/caption_text", "x")]))).rejects.toThrow(/does not exist/);
  expect(rendered).toEqual([]);
  expect(read(base.id).status).toBe("ready_review");
});

test("of two patches at once, only one wins", async () => {
  const both = await Promise.allSettled([
    apply(patch([replace("/scenes/1/caption_text", "Uno")])),
    apply(patch([replace("/scenes/1/caption_text", "Dos")])),
  ]);
  expect(both.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
});

test("a correction that fails QA leaves the reviewed version in place", async () => {
  expect(await apply(patch([replace("/scenes/1/caption_text", "Adiós")]), fakeRender("fail"))).toBe(false);
  expect(read(base.id).status).toBe("ready_review");
  expect(lines.join("\n")).toContain("fail silence");
});

test("an ambiguous comment becomes a question, not a change", async () => {
  const unresolved = [{ comment_id: "c_2", question: "¿El corte o la voz?" }];
  expect(await apply(patch([], { unresolved }))).toBe(true);
  expect(lines).toEqual(["ask Germán (c_2): ¿El corte o la voz?"]);
  expect(read(base.id).status).toBe("ready_review");
});

test("a patch cannot duplicate another sibling's opening", async () => {
  const rendered: VariantManifest[] = [];
  await expect(
    apply(patch([replace("/scenes/0/caption_text", "Gancho question")]), fakeRender("pass", rendered)),
  ).rejects.toThrow(/same opening/);
  expect(rendered).toEqual([]);
});

test("ReviewPatch allows changing /story/style", async () => {
  const { ReviewPatch } = await import("@vs/contracts");
  const raw = patch([replace("/story/style", "soft_blocks")]);
  expect(ReviewPatch.parse(raw).ops).toHaveLength(1);
});
