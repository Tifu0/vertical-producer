import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { approve } from "../../src/commands/approve.js";
import { patchVariant } from "../../src/commands/patch.js";
import { openMigrated, withDatabase } from "../../src/db.js";
import { approvalCode } from "../../src/review/compare.js";
import { confirmed } from "../../src/review/confirm.js";
import { variantById } from "../../src/review/variants.js";
import { fakeRender, newRoot, reviewBatch } from "./fixture.js";

let root: string;
let ids: string[];
const read = (id = "") => withDatabase(root, (db) => variantById(db, id));
const yes = async () => {};
const run = (id = "", confirm: (sha: string) => Promise<void> = yes) => approve(id, root, () => {}, confirm);
beforeEach(async () => {
  root = newRoot();
  ({ ids } = await reviewBatch(root));
});
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

const batches = () => {
  const db = openMigrated(root);
  try {
    return db.prepare("SELECT status, winner_variant_id FROM content_batches").all();
  } finally {
    db.close();
  }
};
const sql = (text: string) => withDatabase(root, (db) => db.exec(text));

test("one wins, the others are rejected, and approving twice changes nothing", async () => {
  expect(await run(ids[1])).toBe(0);
  expect(ids.map((id) => read(id).status)).toEqual(["rejected", "winner", "rejected"]);
  expect(batches()).toEqual([{ status: "approved", winner_variant_id: ids[1] }]);
  const never = () => Promise.reject(new Error("asked twice"));
  expect(await run(ids[1], never)).toBe(0);
  await expect(run(ids[0])).rejects.toThrow(/not allowed: rejected -> winner/);
});

test("a corrected version replaces the one that Germán saw first", async () => {
  const base = read(ids[0]);
  const op = { op: "replace", path: "/scenes/1/caption_text", value: "Adiós", comment_id: "c_1" };
  const patch = {
    ...{ schema_version: "1.0", review_id: "rev_1", variant_id: base.id, base_version: 1 },
    ...{ base_manifest_sha256: base.manifestSha256, ops: [op] },
  };
  await patchVariant(root, patch, fakeRender(), () => {});
  await expect(run(ids[0])).rejects.toThrow(/superseded -> winner/);
  expect(await run(`${ids[0]}_v2`)).toBe(0);
  expect(read(ids[0]).status).toBe("superseded");
});

test("without QA, with another video or without a required label there is no approval", async () => {
  writeFileSync(join(root, `workspace/renders/${ids[0]}/v1/master.mp4`), "another");
  await expect(run(ids[0])).rejects.toThrow(/not the video that passed QA/);
  sql(`UPDATE variants SET status = 'qa_failed' WHERE id = '${ids[1]}'`);
  await expect(run(ids[1])).rejects.toThrow(/qa_failed -> winner/);
  sql(`UPDATE variants SET manifest_json = json_set(manifest_json, '$.compliance.disclosure.tiktok', json('false'))
       WHERE id = '${ids[2]}'`);
  await expect(run(ids[2])).rejects.toThrow(/required one cannot be removed/);
  expect(batches()).toEqual([{ status: "in_review", winner_variant_id: null }]);
});

test("Germán confirms: in Claude Code with its own question, and anywhere else with the code of the video", async () => {
  const { mp4_sha256: sha } = read(ids[0]).report;
  const answer = (text: string) => async () => text;
  await confirmed(sha, { CLAUDECODE: "1" }, null);
  await confirmed(sha, {}, answer(` ${approvalCode(sha).toUpperCase()} `));
  await expect(confirmed(sha, {}, answer("sí"))).rejects.toThrow(/not the code/);
  await expect(confirmed(sha, {}, null)).rejects.toThrow(/in a terminal/);
  await expect(run(ids[0], (hash) => confirmed(hash, {}, null))).rejects.toThrow(/in a terminal/);
  expect(read(ids[0]).status).toBe("ready_review");
});
