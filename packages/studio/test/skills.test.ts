import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CampaignBrief, ReviewPatch, VariantManifest } from "@vs/contracts";
import { expect, test } from "vitest";
import { manifest } from "../../contracts/test/fixtures.js";
import { readManifest } from "../src/qa/content.js";
import { Translation, translate } from "../src/review/localize.js";

const SKILLS = join(import.meta.dirname, "../../../.claude/skills");
const read = (skill: string, name: string): unknown =>
  JSON.parse(readFileSync(join(SKILLS, skill, `${name}.example.json`), "utf8"));

test.each(["vertical-batch", "app-promo", "story"])("the examples of /%s meet the contract", (skill) => {
  const brief = CampaignBrief.parse(read(skill, "brief"));
  const manifest = VariantManifest.parse(readManifest(read(skill, "variant")));
  expect(manifest).toMatchObject({ mode: brief.mode, profile_id: brief.profile_id });
  expect(brief.allowed_archetypes).toContain(manifest.visual_archetype);
});

test("the example of /apply-review meets the contract", () => {
  expect(ReviewPatch.parse(read("apply-review", "patch")).ops).toHaveLength(1);
});

test("the example of /publish translates every text of a video", () => {
  const english = translate(
    VariantManifest.parse(manifest()),
    Translation.parse(read("publish", "translation")),
    "v",
  );
  expect(VariantManifest.parse(english)).toMatchObject({ locale: "en", derived_from: "var_abc1" });
});
