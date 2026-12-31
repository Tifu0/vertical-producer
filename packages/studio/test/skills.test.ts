import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CampaignBrief, ReviewPatch, VariantManifest } from "@vs/contracts";
import { expect, test } from "vitest";
import { readManifest } from "../src/qa/content.js";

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
