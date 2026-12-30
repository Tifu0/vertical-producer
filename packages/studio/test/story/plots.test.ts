import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VariantManifest } from "@vs/contracts";
import { afterEach, beforeEach, expect, test } from "vitest";
import { storyManifest } from "../../../contracts/test/fixtures.js";
import { renderVariant } from "../../src/commands/render.js";
import { localMigrations, migrate, openDatabase } from "../../src/db.js";
import { databasePath } from "../../src/paths.js";
import { repeatedPlot } from "../../src/story/plots.js";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "vs-plots-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

const story = (
  id: string,
  plot: { premise?: string; ending?: string } = {},
  derived: string | null = null,
) => {
  const m = storyManifest();
  return VariantManifest.parse({
    ...m,
    variant_id: id,
    locale: derived ? "en" : "es",
    derived_from: derived,
    story: { ...m.story, ...plot },
  });
};

function store(manifest: VariantManifest, status: string) {
  const db = openDatabase(databasePath(root));
  migrate(db, localMigrations());
  db.exec(`
    INSERT OR IGNORE INTO profiles(id,name,brand_kit_json,voice_config_json,audio_policy_json) VALUES('p','n','{}','{}','{}');
    INSERT OR IGNORE INTO campaigns(id,profile_id,mode,objective,title,brief_json) VALUES('c','p','story','organic_growth','t','{}');
    INSERT OR IGNORE INTO content_batches(id,campaign_id) VALUES('b','c');`);
  db.prepare(
    `INSERT INTO variants(id,batch_id,variant_slot,visual_archetype,hook_strategy,manifest_json,manifest_sha256,
       disclosure_json,status,mp4_sha256,qa_report_json) VALUES(?,'b',(SELECT count(*) + 1 FROM variants),'story_3d','question',?,'s','{}',?,'x','{}')`,
  ).run(manifest.variant_id, JSON.stringify(manifest), status);
  db.close();
}

const REWORDED = {
  premise: "Alguien se ha comido la pizza de Bruno, y Luna le echa la culpa a un gato que no existe",
  ending: "Del pelo de Luna cae la última porción y eso la delata",
};

test("a story that repeats the premise and the ending of an approved one is found, even reworded", () => {
  store(story("var_old"), "winner");
  expect(repeatedPlot(root, story("var_new", REWORDED))).toBe("var_old");
});

test("the same premise with another ending is a new story, and so is the reverse", () => {
  store(story("var_old"), "winner");
  const { premise, ending } = REWORDED;
  expect(
    repeatedPlot(root, story("var_new", { premise, ending: "Aparece el gato con un bigote de tomate" })),
  ).toBeNull();
  expect(
    repeatedPlot(root, story("var_new", { premise: "Luna esconde un examen suspenso en el horno", ending })),
  ).toBeNull();
});

test("only approved stories count, and never the story itself or its original", () => {
  store(story("var_old"), "rejected");
  expect(repeatedPlot(root, story("var_new"))).toBeNull();
  store(story("var_two"), "draft");
  expect(repeatedPlot(root, story("var_new"))).toBeNull();
  rmSync(join(root, "workspace"), { recursive: true });
  store(story("var_old"), "winner");
  expect(repeatedPlot(root, story("var_old"))).toBeNull();
  expect(repeatedPlot(root, story("var_eng", {}, "var_old"))).toBeNull();
});

test("without a database there is nothing to repeat", () => {
  expect(repeatedPlot(root, story("var_new"))).toBeNull();
});

test("a repeated story stops before spending time on the voice", async () => {
  store(story("var_old"), "winner");
  mkdirSync(join(root, "assets"));
  writeFileSync(join(root, "assets", "licenses.json"), "{}");
  const voice = () => Promise.reject(new Error("it should not get here"));
  await expect(renderVariant(root, story("var_new", REWORDED), null, voice)).rejects.toThrow("var_old");
});
