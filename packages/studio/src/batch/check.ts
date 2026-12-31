import type { CampaignBrief, Rights, VariantManifest } from "@vs/contracts";
import { samePlot } from "../story/plots.js";

/** Two stretches that share less than this part of the shorter one are different sections. */
const SAME_SECTION = 0.5;

type Section = { sha256: string; from: number; to: number };

const sections = (manifest: VariantManifest): Section[] =>
  manifest.scenes.flatMap((s) =>
    s.renderer === "clip" ? [{ sha256: s.source_sha256, from: s.in_sec, to: s.out_sec }] : [],
  );
const seconds = (parts: Section[]) => parts.reduce((sum, { from, to }) => sum + to - from, 0);

function sameSection(a: Section[], b: Section[]): boolean {
  const shared = a.flatMap((x) =>
    b
      .filter((y) => y.sha256 === x.sha256)
      .map((y) => Math.max(0, Math.min(x.to, y.to) - Math.max(x.from, y.from))),
  );
  return shared.reduce((sum, s) => sum + s, 0) >= SAME_SECTION * Math.min(seconds(a), seconds(b));
}

/** What is seen and read first. */
export function openingOf({ scenes: [first] }: VariantManifest): string {
  const text = first?.renderer === "clip" ? (first.hook_title ?? first.caption_text) : first?.caption_text;
  return text ?? "";
}

/** Punctuation and capitals do not make another hook. */
const opening = (manifest: VariantManifest) =>
  openingOf(manifest)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const repeats = (values: readonly string[]) => new Set(values).size < values.length;

/** What only shows when the three variants are read together (specs §3.3). */
export function batchProblems(variants: readonly VariantManifest[], rights: Rights): string[] {
  const problems: string[] = [];
  if (repeats(variants.map((v) => v.hook_strategy)))
    problems.push("hook_strategy: each variant needs a different one");
  if (repeats(variants.map(opening)))
    problems.push("two variants have the same opening: another hook_strategy needs another first sentence");
  const [first, ...rest] = variants;
  if (first?.mode === "zero_source" && rest.every((v) => v.visual_archetype === first.visual_archetype))
    problems.push("visual_archetype: at least two variants must differ");
  if (first?.mode === "source_clip" && rest.every((v) => sameSection(sections(first), sections(v))))
    problems.push("at least two variants must come from a different section of the video");
  const [plot, ...others] = variants.flatMap((v) => (v.story ? [v.story] : []));
  if (plot && others.every((other) => samePlot(plot, other)))
    problems.push("at least two stories must have another plot: change what happens, not the wording");
  // Permission is not enough to monetize: YouTube asks for something that the original does not have (specs §3.1).
  if (rights !== "own")
    variants.forEach((v, i) => {
      if (v.scenes.every((s) => s.renderer === "clip"))
        problems.push(`${i + 1}: someone else's video needs added context: a card or a voiceover`);
    });
  return problems;
}

type Ids = Pick<VariantManifest, "variant_id" | "batch_id" | "campaign_id" | "profile_id"> &
  Partial<Pick<VariantManifest, "version" | "locale">>;

/** What a manifest must share with its brief and its batch. */
export function briefProblems(manifest: VariantManifest, brief: CampaignBrief, ids: Ids): string[] {
  const expected = { mode: brief.mode, locale: brief.primary_locale, version: 1, ...ids };
  const problems = Object.entries(expected).flatMap(([key, value]) =>
    manifest[key as keyof typeof expected] === value ? [] : [`${key}: must be ${value}`],
  );
  if (!brief.allowed_archetypes.includes(manifest.visual_archetype))
    problems.push(`visual_archetype: the brief only allows ${brief.allowed_archetypes.join(", ")}`);
  if (brief.mode === "story" && brief.story.style && manifest.story?.style !== brief.story.style)
    problems.push(`style: the brief asks for ${brief.story.style}`);
  const total = manifest.scenes.reduce((sum, s) => sum + s.duration_sec, 0);
  const { min, max } = brief.duration_sec;
  if (total < min || total > max)
    problems.push(`it lasts ${total.toFixed(1)} s and the brief asks for ${min} to ${max} s`);
  return problems;
}
