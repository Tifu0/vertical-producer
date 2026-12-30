import { readFileSync } from "node:fs";
import { extname, join } from "node:path";
import type { VariantManifest } from "@vs/contracts";
import { z } from "zod";
import type { Transcript } from "../audio/transcribe.js";
import { TITLE_SEC } from "../clip/edits.js";
import { type ClipScene, captionLift } from "../clip/layout.js";
import { safePath } from "../paths.js";

export type HyperframesScene = Extract<VariantManifest["scenes"][number], { renderer: "hyperframes" }>;
export type ProjectFile = { name: string; data: Buffer };

// QA reads `allow_static` so as not to require motion; the templates ignore it.
const Common = z.strictObject({ allow_static: z.boolean().optional() });

/** One gesture per photo change, as `vs capture` writes them: "x y" as a percentage of the screen, or "-" for none. */
const Taps = z.string().regex(/^(-|\d{1,3}(\.\d)? \d{1,3}(\.\d)?)(, (-|\d{1,3}(\.\d)? \d{1,3}(\.\d)?))*$/);

const TEMPLATES: Record<string, { vars: z.ZodType; needsImage: boolean }> = {
  captions: { vars: Common, needsImage: false },
  kinetic_hook: { vars: Common, needsImage: false },
  app_mockup: {
    vars: Common.extend({
      title: z.string().min(1).max(60),
      taps: Taps.optional(),
      cues: z.string().optional(),
    }),
    needsImage: true,
  },
};
const IMAGE = /^\.(png|jpe?g|webp)$/i;
const MAX_WORDS = 5;
/** Captions start with a word and gestures end with one: this close to it, they wait for it instead of falling in a pause. */
const SNAP_LETTERS = 4;

/**
 * Second at which a fraction of the text has been spoken. It counts letters, not words, because the transcript
 * writes "49 €" where the caption or the script may say something else.
 */
function timeAt(
  fraction: number,
  words: Transcript["words"],
  durationSec: number,
  edge: "start" | "end",
): number {
  const total = words.reduce((sum, w) => sum + w.word.trim().length, 0);
  if (total === 0) return fraction * durationSec;
  let left = fraction * total;
  let nearest = { distance: SNAP_LETTERS, at: Number.NaN };
  let between = durationSec;
  for (const { word, start, end } of words) {
    const length = word.trim().length;
    const distance = Math.abs(edge === "start" ? left : left - length);
    if (distance < nearest.distance) nearest = { distance, at: edge === "start" ? start : end };
    if (left >= 0 && left < length) between = start + (left / length) * (end - start);
    left -= length;
  }
  return Number.isNaN(nearest.at) ? between : nearest.at;
}

/**
 * Millisecond of each gesture. `cues` are phrases of the caption separated by "|": the gesture happens when the
 * voice finishes its phrase. Without them, gestures are spread evenly and may not match what is being said.
 */
function gestureTimes(scene: HyperframesScene, count: number, words: Transcript["words"]): number[] {
  const { cues } = scene.template_vars;
  if (typeof cues !== "string")
    return Array.from({ length: count }, (_, i) =>
      Math.round(((i + 1) * scene.duration_sec * 1000) / (count + 1)),
    );
  const phrases = cues.split("|").map((cue) => cue.trim());
  if (phrases.length !== count) throw new Error(`${scene.id}: ${count} taps need ${count} cues`);
  const letters = (text: string) => text.replace(/\s/g, "").length;
  let from = 0;
  return phrases.map((phrase) => {
    const found = phrase ? scene.caption_text.indexOf(phrase, from) : -1;
    if (found < 0)
      throw new Error(`${scene.id}: the cue "${phrase}" is not in the caption, or not in this order`);
    from = found + phrase.length;
    const fraction = letters(scene.caption_text.slice(0, from)) / letters(scene.caption_text);
    return Math.round(timeAt(fraction, words, scene.duration_sec, "end") * 1000);
  });
}

/** Groups of up to 5 words that do not cross sentences and appear when they are heard. */
function chunkCaption(text: string, durationSec: number, words: Transcript["words"]) {
  const groups = text.split(/(?<=[.?!…])\s+/).flatMap((sentence) => {
    const parts = sentence.split(/\s+/).filter(Boolean);
    const count = Math.ceil(parts.length / MAX_WORDS);
    const cut = (i: number) => Math.round((i * parts.length) / count);
    return Array.from({ length: count }, (_, i) => parts.slice(cut(i), cut(i + 1)).join(" "));
  });
  const letters = groups.reduce((sum, group) => sum + group.length, 0);
  let done = 0;
  const starts = groups.map((group) => {
    const at = done === 0 ? 0 : timeAt(done / letters, words, durationSec, "start");
    done += group.length;
    return Math.round(at * 1000);
  });
  return groups.map((text, i) => ({
    text,
    start: starts[i] ?? 0,
    end: starts[i + 1] ?? Math.round(durationSec * 1000),
  }));
}

/** `<` would close the script if HyperFrames inlines it, and it looks for URLs in the project to download them. */
const toScript = (value: unknown) =>
  `window.SCENE = ${JSON.stringify(value).replaceAll("<", "\\u003c").replaceAll("/", "\\/")};\n`;

/** Turns a scene into a self-contained HyperFrames project. Does not write to disk. */
export function compileScene(
  root: string,
  scene: HyperframesScene,
  fps: number,
  words: Transcript["words"] = [],
): ProjectFile[] {
  const template = Object.hasOwn(TEMPLATES, scene.template) ? TEMPLATES[scene.template] : undefined;
  if (!template) throw new Error(`unknown template: ${scene.template}`);
  const vars = template.vars.safeParse(scene.template_vars);
  if (!vars.success) throw new Error(`${scene.id}: ${z.prettifyError(vars.error)}`);
  if (template.needsImage && scene.media_assets.length === 0)
    throw new Error(`${scene.id}: ${scene.template} needs an image`);
  const { taps } = scene.template_vars;
  const gestures = typeof taps === "string" ? taps.split(",").length : 0;
  if (template.needsImage && gestures !== scene.media_assets.length - 1)
    throw new Error(
      `${scene.id}: ${scene.media_assets.length} images need ${scene.media_assets.length - 1} taps`,
    );

  const media = scene.media_assets.map((path, i) => {
    if (!IMAGE.test(extname(path))) throw new Error(`${scene.id}: ${path} is not a supported image`);
    return { name: `media-${i}${extname(path)}`, data: readFileSync(safePath(root, path)) };
  });
  const data = {
    duration: scene.duration_sec,
    vars: vars.data,
    chunks: chunkCaption(scene.caption_text, scene.duration_sec, words),
    media: media.map((file) => file.name),
    tapTimes: gestureTimes(scene, gestures, words),
  };
  return [...project(root, scene.template, data, fps), ...media];
}

/** The captions of a clip, without a background: they are captured separately and go over the video. */
export function compileCaptions(root: string, scene: ClipScene, words: Transcript["words"]): ProjectFile[] {
  const { caption_text, duration_sec: duration, hook_title: title } = scene;
  const chunks = chunkCaption(caption_text, duration, words);
  const titleEnd = TITLE_SEC * 1000;
  // When something starts to move. Between these moments the captions are a still picture.
  const moments = [...chunks.map((c) => c.start), ...(title ? [titleEnd] : [])];
  const data = { duration, chunks, lift: captionLift(scene), title, titleEnd, moments };
  return project(root, "clip_captions", data, 0);
}

function project(
  root: string,
  template: string,
  data: { duration: number; [key: string]: unknown },
  fps: number,
): ProjectFile[] {
  const compositions = join(root, "compositions");
  const html = readFileSync(join(compositions, template, "index.html"), "utf8")
    .replace("{{duration}}", String(data.duration))
    .replace("{{fps}}", String(fps));
  return [
    { name: "index.html", data: Buffer.from(html) },
    { name: "data.js", data: Buffer.from(toScript(data)) },
    ...["base.css", "scene.js"].map((name) => ({
      name,
      data: readFileSync(join(compositions, "shared", name)),
    })),
    { name: "archivo.woff2", data: readFileSync(join(root, "assets", "fonts", "archivo.woff2")) },
  ];
}
