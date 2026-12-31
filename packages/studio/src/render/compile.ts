import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { bareWord, type Insert, type VariantManifest } from "@vs/contracts";
import { z } from "zod";
import type { Transcript } from "../audio/transcribe.js";
import { popupTimes, TITLE_SEC } from "../clip/edits.js";
import { type ClipScene, captionLift } from "../clip/layout.js";
import { safePath } from "../paths.js";

export type HyperframesScene = Extract<VariantManifest["scenes"][number], { renderer: "hyperframes" }>;
export type ProjectFile = { name: string; data: Buffer };

// QA reads `allow_static` so as not to require motion; the templates ignore it.
const Common = z.strictObject({ allow_static: z.boolean().optional() });

/** One gesture per photo change, as `vs capture` writes them: "x y" as a percentage of the screen, or "-" for none. */
const Taps = z.string().regex(/^(-|\d{1,3}(\.\d)? \d{1,3}(\.\d)?)(, (-|\d{1,3}(\.\d)? \d{1,3}(\.\d)?))*$/);
/** Point of the last photo where the camera ends, such as the figure that is the news. Same format as one tap. */
const Focus = z.string().regex(/^\d{1,3}(\.\d)? \d{1,3}(\.\d)?$/);

const TEMPLATES: Record<string, { vars: z.ZodType; needsImage: boolean }> = {
  captions: { vars: Common, needsImage: false },
  kinetic_hook: { vars: Common, needsImage: false },
  story_3d: { vars: Common, needsImage: false },
  app_mockup: {
    vars: Common.extend({
      title: z.string().min(1).max(60),
      taps: Taps.optional(),
      cues: z.string().optional(),
      focus: Focus.optional(),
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

/** Millisecond at which the camera goes to `focus`: after the last photo has been seen whole. */
function focusTime(scene: HyperframesScene, tapTimes: number[]): number | null {
  if (scene.template_vars.focus === undefined) return null;
  const since = tapTimes.at(-1) ?? 0;
  return Math.round(since + Math.min(1100, (scene.duration_sec * 1000 - since) * 0.6));
}

/** A tap or a zoom that is seen is also heard. They are not in the manifest because their moment depends on the voice. */
export function gestureSounds(scene: HyperframesScene, words: Transcript["words"]) {
  const { taps } = scene.template_vars;
  const gestures = typeof taps === "string" ? taps.split(",").map((tap) => tap.trim()) : [];
  const times = gestureTimes(scene, gestures.length, words);
  const whoosh = (ms: number) => ({ asset: "assets/sfx/whoosh.wav", at: ms / 1000, gainDb: -12 });
  const sounds = times.flatMap((ms, i) =>
    gestures[i] === "-"
      ? [whoosh(ms)]
      : [{ asset: "assets/sfx/tap.wav", at: ms / 1000, gainDb: -6 }, whoosh(ms)],
  );
  const zoom = focusTime(scene, times);
  return zoom === null ? sounds : [...sounds, whoosh(zoom)];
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
  let before = 0;
  return groups.map((text, i) => {
    const start = starts[i] ?? 0;
    const end = starts[i + 1] ?? Math.round(durationSec * 1000);
    let last = start;
    const parts = [...text.matchAll(/\S+/g)].map(({ 0: word, index }) => {
      const at = index === 0 ? start : timeAt((before + index) / letters, words, durationSec, "start") * 1000;
      last = Math.min(end, Math.max(last, Math.round(at)));
      return { text: word, start: last };
    });
    before += text.length;
    return { text, start, end, words: parts };
  });
}

/** `<` would close the script if HyperFrames inlines it, and it looks for URLs in the project to download them. */
const toScript = (value: unknown) =>
  `window.SCENE = ${JSON.stringify(value).replaceAll("<", "\\u003c").replaceAll("/", "\\/")};\n`;

/** What the page needs to know: no names, plot or voices. */
function storyData(scene: HyperframesScene, story: VariantManifest["story"], words: Transcript["words"]) {
  const seen = new Set(scene.shot?.actors.map((actor) => actor.id));
  const cast = story?.cast.filter(({ id }) => seen.has(id)).map(({ id, look }) => [id, look]) ?? [];
  return {
    shot: scene.shot,
    cast: Object.fromEntries(cast),
    words: words.map(({ start, end }) => ({ start, end })),
  };
}

/** Everything a story scene draws with. Only its set and its style travel, so the cache ignores changes in the rest. */
function storyFiles(root: string, scene: HyperframesScene, story: VariantManifest["story"]): ProjectFile[] {
  if (!scene.shot || !story) throw new Error(`${scene.id}: story_3d needs a shot and the cast of a story`);
  const folder = join(root, "compositions", "story_3d");
  const chosen = (kind: "sets" | "styles", name: string) => {
    const file = join(folder, kind, `${name}.js`);
    if (existsSync(file)) return readFileSync(file);
    const known = readdirSync(join(folder, kind)).map((entry) => basename(entry, ".js"));
    throw new Error(`${scene.id}: "${name}" is not in ${kind}: ${known.join(", ")}`);
  };
  const three = dirname(fileURLToPath(import.meta.resolve("three")));
  return [
    { name: "set.js", data: chosen("sets", scene.shot.set) },
    { name: "style.js", data: chosen("styles", story.style) },
    ...readdirSync(folder)
      .filter((name) => name.endsWith(".js"))
      .map((name) => ({ name, data: readFileSync(join(folder, name)) })),
    ...["three.module.js", "three.core.js"].map((name) => ({ name, data: readFileSync(join(three, name)) })),
    {
      name: "RoundedBoxGeometry.js",
      data: readFileSync(fileURLToPath(import.meta.resolve("three/addons/geometries/RoundedBoxGeometry.js"))),
    },
  ];
}

/** Turns a scene into a self-contained HyperFrames project. Does not write to disk. */
export function compileScene(
  root: string,
  scene: HyperframesScene,
  fps: number,
  words: Transcript["words"] = [],
  story?: VariantManifest["story"],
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
  const tapTimes = gestureTimes(scene, gestures, words);
  const data = {
    duration: scene.duration_sec,
    vars: vars.data,
    chunks: chunkCaption(scene.caption_text, scene.duration_sec, words),
    media: media.map((file) => file.name),
    tapTimes,
    focusTime: focusTime(scene, tapTimes),
    ...(scene.template === "story_3d" && { story: storyData(scene, story, words) }),
  };
  const engine = scene.template === "story_3d" ? storyFiles(root, scene, story) : [];
  return [...project(root, scene.template, data, fps), ...engine, ...media];
}

/** The entrance of a group, the pop of a word and the exit of the title last this at most (compositions/shared/scene.js). */
const MOVING_MS = 200;

/** The captions of a clip, without a background: they are captured separately and go over the video. */
export function compileCaptions(
  root: string,
  scene: ClipScene,
  words: Transcript["words"],
  fps: number,
): ProjectFile[] {
  const { caption_text, duration_sec: duration, hook_title: title } = scene;
  const keys = new Set(scene.key_words.map(bareWord));
  const chunks = chunkCaption(caption_text, duration, words).map((chunk) => ({
    ...chunk,
    words: chunk.words.map((word) => ({ ...word, key: keys.has(bareWord(word.text)) })),
  }));
  const popups = popupTimes(scene, fps).map(({ start, end, ...rest }) => ({
    ...rest,
    start: Math.round(start * 1000),
    end: Math.round(end * 1000),
  }));
  const titleEnd = TITLE_SEC * 1000;
  // Between these stretches the captions are a still picture.
  const starts = [...chunks.flatMap((c) => c.words.map((w) => w.start)), ...(title ? [0, titleEnd] : [])];
  const moving = [
    ...starts.map((start) => ({ start, end: start + MOVING_MS })),
    ...popups.map(({ start, end }) => ({ start, end })),
  ];
  const data = { duration, chunks, lift: captionLift(scene), title, titleEnd, popups, moving };
  const files = project(root, "clip_captions", data, 0);
  // Only when it is needed: it is 2 MB.
  return popups.some((p) => p.emoji) ? [...files, font(root, "noto-color-emoji.woff2")] : files;
}

/** One moment of full screen. Everything in it moves, so all its frames are photographed. */
export function compileInsert(root: string, insert: Insert, duration: number): ProjectFile[] {
  const moving = [{ start: 0, end: duration * 1000 }];
  if (insert.kind !== "image") return project(root, "clip_insert", { duration, insert, moving }, 0);
  if (!IMAGE.test(extname(insert.asset))) throw new Error(`${insert.asset} is not a supported image`);
  const media = `media${extname(insert.asset)}`;
  const files = project(root, "clip_insert", { duration, insert: { kind: "image", media }, moving }, 0);
  return [...files, { name: media, data: readFileSync(safePath(root, insert.asset)) }];
}

const font = (root: string, name: string): ProjectFile => ({
  name,
  data: readFileSync(join(root, "assets", "fonts", name)),
});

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
    font(root, "archivo.woff2"),
  ];
}
