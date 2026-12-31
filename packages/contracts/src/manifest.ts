import { z } from "zod";
import {
  Archetype,
  AssetPath,
  bareWord,
  hasContent,
  Id,
  Locale,
  Mode,
  NO_CONTENT,
  POPUP_CONTENT,
  SCHEMA_VERSION,
  Sha256,
  SpokenText,
  URL_LIKE,
  ZoomStyle,
} from "./common.js";
import { AiFact, Disclosure, decideDisclosure } from "./disclosure.js";
import { Shot, Story, storyProblems } from "./story.js";

const Sfx = z.strictObject({
  asset: AssetPath,
  offset_sec: z.number().min(0),
  gain_db: z.number().min(-40).max(0),
});

const SceneBase = z.strictObject({
  id: z.string().regex(/^sc_[a-z0-9_]{2,40}$/),
  duration_sec: z.number().min(0.5).max(180),
  caption_text: z.string().min(1).max(600),
  claim_ids: z.array(Id).default([]),
  sfx: z.array(Sfx).max(6).default([]),
});

const Crop = z.strictObject({
  x: z.int().min(0),
  y: z.int().min(0),
  w: z.int().min(2),
  h: z.int().min(2),
});

/** Stretch in seconds of the source video, like `in_sec`. */
const Stretch = z
  .strictObject({ from_sec: z.number().min(0), to_sec: z.number().positive() })
  .refine((s) => s.to_sec > s.from_sec, "ends before it starts");

const Zoom = Stretch.safeExtend({ style: ZoomStyle.default("punch") });

const Popup = z.strictObject({ at_sec: z.number().min(0), ...POPUP_CONTENT }).refine(hasContent, NO_CONTENT);

/** Full screen for a moment, in place of the picture. The voice and the captions go on. */
const InsertBase = z.strictObject({ from_sec: z.number().min(0), to_sec: z.number().positive() });
const Insert = z.discriminatedUnion("kind", [
  InsertBase.extend({ kind: z.literal("image"), asset: AssetPath }),
  InsertBase.extend({
    kind: z.literal("figure"),
    text: z.string().min(1).max(12),
    label: z.string().min(1).max(40),
    /** Draws a line that goes up or down behind the figure. */
    trend: z.enum(["up", "down"]).nullable().default(null),
  }),
  InsertBase.extend({
    kind: z.literal("bars"),
    label: z.string().min(1).max(40),
    bars: z
      .array(
        z.strictObject({
          label: z.string().min(1).max(14),
          text: z.string().min(1).max(12),
          value: z.number().positive(),
        }),
      )
      .min(2)
      .max(4),
  }),
]);
export type Insert = z.infer<typeof Insert>;

/** The texts of an insert, all of them written by the agent. */
export const insertTexts = (insert: Insert): string[] => {
  if (insert.kind === "image") return [];
  if (insert.kind === "figure") return [insert.text, insert.label];
  return [insert.label, ...insert.bars.flatMap((bar) => [bar.label, bar.text])];
};
export const numbersIn = (text: string): string[] => text.match(/\d+([.,]\d+)*/g) ?? [];

const UNITS = [
  { symbol: "%", spoken: /\s*(?:%|por\s+ciento\b)/ },
  { symbol: "€", spoken: /\s*(?:€|euros?\b)/ },
  { symbol: "$", spoken: /\s*(?:\$|d[oó]lares\b|dollars?\b)/ },
] as const;

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Numbers in on-screen graphics/tables that are not backed by the caption (including units like %, €, $). */
export function unbackedNumbers(caption: string, texts: readonly string[]): string[] {
  const said = numbersIn(caption);
  const missing: string[] = [];
  for (const text of texts) {
    for (const match of text.matchAll(/(\d+(?:[.,]\d+)*)\s*(%|€|\$)?/g)) {
      const value = match[1] ?? "";
      const unitSymbol = match[2];
      if (!said.includes(value)) {
        missing.push(match[0].trim());
        continue;
      }
      const unit = UNITS.find((u) => u.symbol === unitSymbol);
      if (unit && !new RegExp(`${escaped(value)}${unit.spoken.source}`, "i").test(caption))
        missing.push(match[0].trim());
    }
  }
  return missing;
}

/** Section of an existing video. It keeps its audio, so there is no text for TTS. */
const ClipScene = SceneBase.extend({
  renderer: z.literal("clip"),
  source_sha256: Sha256,
  in_sec: z.number().min(0),
  out_sec: z.number().positive(),
  layout: z.enum(["face_track", "split_v", "screen_over_cam", "blur_fit"]),
  crops: z.array(Crop).max(2).default([]),
  /** Pauses taken out of the section. `duration_sec` does not count them. */
  cuts: z.array(Stretch).max(40).default([]),
  /** Stretches seen closer, around the face. */
  zooms: z.array(Zoom).max(20).default([]),
  inserts: z.array(Insert).max(8).default([]),
  /** They take turns at the top, above the face. */
  popups: z.array(Popup).max(12).default([]),
  /** Words of the caption that carry the idea and stand out. The longest word seldom does. */
  key_words: z.array(z.string().regex(/^\S+$/)).max(20).default([]),
  /** Shown at the top during the first seconds. */
  hook_title: z.string().min(1).max(60).nullable().default(null),
  tts_spoken_text: z.null(),
});

const HyperframesScene = SceneBase.extend({
  renderer: z.literal("hyperframes"),
  template: z.string().regex(/^[a-z0-9_]{3,60}$/),
  template_vars: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({}),
  media_assets: z.array(AssetPath).default([]),
  tts_spoken_text: SpokenText,
  shot: Shot.optional(),
});

export const VariantManifest = z
  .strictObject({
    schema_version: z.literal(SCHEMA_VERSION),
    variant_id: Id,
    batch_id: Id,
    campaign_id: Id,
    profile_id: Id,
    version: z.int().min(1),
    locale: Locale,
    derived_from: Id.nullable(),
    mode: Mode,
    visual_archetype: Archetype,
    hook_strategy: z.enum([
      "pain_point",
      "paradox",
      "number_first",
      "demo_first",
      "question",
      "mistake",
      "before_after",
    ]),
    /** Only in stories. */
    story: Story.optional(),
    compliance: z.strictObject({ ai_facts: z.array(AiFact), disclosure: Disclosure }),
    canvas: z.strictObject({
      width: z.literal(1080),
      height: z.literal(1920),
      fps: z.union([z.literal(24), z.literal(25), z.literal(30), z.literal(50), z.literal(60)]),
      safe_zone: z.strictObject({
        top_px: z.literal(269),
        bottom_px: z.literal(672),
        left_px: z.literal(65),
        right_px: z.literal(120),
      }),
    }),
    audio: z.strictObject({
      tts: z
        .strictObject({ engine: z.enum(["zonos3_mini", "qwen3_tts"]), voice_id: z.string().min(1) })
        .nullable(),
      music_track: AssetPath.nullable(),
      music_ducking: z.boolean(),
      target_lufs: z.literal(-16),
    }),
    scenes: z
      .array(z.discriminatedUnion("renderer", [ClipScene, HyperframesScene]))
      .min(1)
      .max(40),
    platform_copy: z.strictObject({
      youtube: z.strictObject({ title: z.string().min(1).max(100), description: z.string().max(5000) }),
      instagram: z.strictObject({ caption: z.string().max(2200) }),
      tiktok: z.strictObject({ caption: z.string().max(2200) }),
      x: z.strictObject({ text: z.string().min(1).max(280) }),
    }),
  })
  .superRefine((m, ctx) => {
    const fail = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: "custom", path, message });
    const total = m.scenes.reduce((s, x) => s + x.duration_sec, 0);
    if (total < 3 || total > 180) fail(["scenes"], `total duration ${total.toFixed(2)} s is outside 3-180`);
    if (new Set(m.scenes.map((s) => s.id)).size !== m.scenes.length) fail(["scenes"], "duplicate scene id");
    m.scenes.forEach((s, i) => {
      if (s.renderer === "clip") {
        const removed = s.cuts.reduce((sum, c) => sum + c.to_sec - c.from_sec, 0);
        if (Math.abs(s.out_sec - s.in_sec - removed - s.duration_sec) > 0.05)
          fail(["scenes", i, "duration_sec"], "does not match out_sec - in_sec - cuts");
        for (const name of ["cuts", "zooms", "inserts"] as const) {
          const edges = [s.in_sec, ...s[name].flatMap((x) => [x.from_sec, x.to_sec]), s.out_sec];
          if (edges.some((at, n) => at < (edges[n - 1] ?? 0)))
            fail(["scenes", i, name], "must be in order, inside the section and without overlapping");
        }
        for (const insert of s.inserts) {
          const length = insert.to_sec - insert.from_sec;
          if (length < 0.8 || length > 3) fail(["scenes", i, "inserts"], "must last between 0.8 and 3 s");
          if (s.popups.some((p) => p.at_sec >= insert.from_sec && p.at_sec < insert.to_sec))
            fail(["scenes", i, "inserts"], "a popup cannot come in during an insert");
          // A graph looks like a fact, so it can only show what is said.
          const invented = unbackedNumbers(s.caption_text, insertTexts(insert));
          if (invented.length > 0)
            fail(["scenes", i, "inserts"], `not in the caption: ${invented.join(", ")}`);
        }
        const times = [s.in_sec, ...s.popups.map((p) => p.at_sec), s.out_sec];
        if (times.some((at, n) => at < (times[n - 1] ?? 0)))
          fail(["scenes", i, "popups"], "must be in order and inside the section");
        const said = new Set(s.caption_text.split(/\s+/).map(bareWord));
        const unsaid = s.key_words.filter((word) => !said.has(bareWord(word)));
        if (unsaid.length > 0) fail(["scenes", i, "key_words"], `not in the caption: ${unsaid.join(", ")}`);
        if (s.zooms.length > 0 && s.layout !== "face_track")
          fail(["scenes", i, "zooms"], "only face_track can zoom");
        const need = s.layout === "split_v" || s.layout === "screen_over_cam" ? 2 : 0;
        if (s.crops.length < need) fail(["scenes", i, "crops"], `${s.layout} needs 2 crops`);
      }
    });
    if ((m.mode === "story") !== (m.story !== undefined))
      fail(["story"], "a story needs its cast and plot, and only a story has them");
    if (m.story) {
      const lines = m.scenes.map((s) => ({
        caption: s.caption_text,
        shot: s.renderer === "hyperframes" ? s.shot : undefined,
      }));
      for (const problem of storyProblems(m.story, lines)) fail(problem.path, problem.message);
    }
    if (m.mode === "story" && !m.compliance.ai_facts.includes("stylized_graphics"))
      fail(["compliance", "ai_facts"], "a story uses stylized graphics and must declare stylized_graphics");
    const speaks = m.scenes.some((s) => s.renderer === "hyperframes");
    if (speaks && !m.audio.tts)
      fail(["audio", "tts"], "some scenes have a voiceover but the voice is missing");
    const voiceFacts = ["generic_synthetic_voice", "own_cloned_voice"] as const;
    if (m.audio.tts && !voiceFacts.some((f) => m.compliance.ai_facts.includes(f)))
      fail(["compliance", "ai_facts"], "TTS is used but not declared");
    const expected = decideDisclosure(m.compliance.ai_facts);
    for (const k of Object.keys(expected) as (keyof typeof expected)[])
      if (expected[k] && !m.compliance.disclosure[k])
        fail(["compliance", "disclosure", k], "a label can be added, but a required one cannot be removed");
    if (URL_LIKE.test(m.platform_copy.x.text)) fail(["platform_copy", "x", "text"], "no links on X");
    if ((m.derived_from === null) !== (m.locale === "es"))
      fail(["derived_from"], "in v1 Spanish is the original and English the derived version");
  });
export type VariantManifest = z.infer<typeof VariantManifest>;

/** The voice of a scene: the one of its character in a story, and the only one of the video in the rest. */
export function voiceOf(manifest: VariantManifest, scene: VariantManifest["scenes"][number]): string {
  const speaker = scene.renderer === "hyperframes" ? scene.shot?.speaker : undefined;
  const character = manifest.story?.cast.find(({ id }) => id === speaker);
  return character?.voice_id ?? manifest.audio.tts?.voice_id ?? "";
}
