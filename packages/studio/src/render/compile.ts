import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { bareWord, type Insert, unbackedNumbers, type VariantManifest } from "@vs/contracts";
import { z } from "zod";
import type { Transcript } from "../audio/transcribe.js";
import { POPUP_SEC, popupTimes, SOUND, TITLE_SEC } from "../clip/edits.js";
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

/** Which part of each photo stays on screen, as a percentage of its width: "20 | 50". The middle if it is not given. */
const Positions = z.string().regex(/^(100|\d{1,2})( \| (100|\d{1,2}))*$/);

/** From two to four short texts separated by "|". */
const Points = z.string().regex(/^[^|]{1,40}(\|[^|]{1,40}){1,3}$/);
const pointsOf = (value: unknown) =>
  typeof value === "string" ? value.split("|").map((point) => point.trim()) : [];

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
  broll_kinetic: {
    vars: Common.extend({ cues: z.string().optional(), positions: Positions.optional() }),
    needsImage: true,
  },
  comparison: {
    vars: Common.extend({
      left: z.string().min(1).max(24),
      right: z.string().min(1).max(24),
      left_points: Points,
      right_points: Points,
      cues: z.string().optional(),
    }),
    needsImage: false,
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

/** Fraction of the caption spoken before a letter. */
function spokenBefore({ caption_text: text }: HyperframesScene, index: number): number {
  const letters = (part: string) => part.replace(/\s/g, "").length;
  return letters(text.slice(0, index)) / letters(text);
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
  if (phrases.length !== count) throw new Error(`${scene.id}: ${count} gestures need ${count} cues`);
  let from = 0;
  return phrases.map((phrase) => {
    const found = phrase ? scene.caption_text.indexOf(phrase, from) : -1;
    if (found < 0)
      throw new Error(`${scene.id}: the cue "${phrase}" is not in the caption, or not in this order`);
    from = found + phrase.length;
    return Math.round(timeAt(spokenBefore(scene, from), words, scene.duration_sec, "end") * 1000);
  });
}

/** The beats of a story, each at the second in which the voice starts its phrase. */
export function beatTimes(scene: HyperframesScene, words: Transcript["words"]) {
  let from = 0;
  const beats = (scene.shot?.beats ?? []).map(({ cue, ...beat }) => {
    const found = scene.caption_text.indexOf(cue, from);
    from = found + cue.length;
    const at = found === 0 ? 0 : timeAt(spokenBefore(scene, found), words, scene.duration_sec, "start");
    return { ...beat, cue, at };
  });
  return beats.map((beat, i) => {
    const next = beats.slice(i + 1).find((other) => other.popup)?.at ?? scene.duration_sec;
    return { ...beat, popupEnd: Math.min(beat.at + POPUP_SEC, next, scene.duration_sec) };
  });
}

/** Millisecond at which the camera goes to `focus`: after the last photo has been seen whole. */
function focusTime(scene: HyperframesScene, tapTimes: number[]): number | null {
  if (scene.template_vars.focus === undefined) return null;
  const since = tapTimes.at(-1) ?? 0;
  return Math.round(since + Math.min(1100, (scene.duration_sec * 1000 - since) * 0.6));
}

/** What happens during a scene: a tap at "x y", "-" for a change of photo or "point" for a new row of a comparison. */
function gesturesOf({ template, template_vars, media_assets }: HyperframesScene): string[] {
  if (template === "broll_kinetic") return media_assets.slice(1).map(() => "-");
  if (template === "comparison") return pointsOf(template_vars.left_points).map(() => "point");
  const { taps } = template_vars;
  return typeof taps === "string" ? taps.split(",").map((tap) => tap.trim()) : [];
}

/** What is seen is also heard. These sounds are not in the manifest because their moment depends on the voice. */
export function gestureSounds(scene: HyperframesScene, words: Transcript["words"]) {
  const gestures = gesturesOf(scene);
  const times = gestureTimes(scene, gestures.length, words);
  const whoosh = (ms: number) => ({ asset: "assets/sfx/whoosh.wav", at: ms / 1000, gainDb: -12 });
  const sounds = times.flatMap((ms, i) => {
    if (gestures[i] === "point") return [{ ...SOUND.popup, at: ms / 1000 }];
    const tap = { asset: "assets/sfx/tap.wav", at: ms / 1000, gainDb: -6 };
    return gestures[i] === "-" ? [whoosh(ms)] : [tap, whoosh(ms)];
  });
  const zoom = focusTime(scene, times);
  const beats = beatTimes(scene, words).flatMap(({ at, zoom, popup }) => [
    ...(zoom ? [{ ...SOUND[zoom], at }] : []),
    ...(popup ? [{ ...SOUND.popup, at }] : []),
  ]);
  return [...sounds, ...(zoom === null ? [] : [whoosh(zoom)]), ...beats];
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

/** With chosen words, only those stand out; without them, the template looks for one in each group. */
function markKeys(chunks: ReturnType<typeof chunkCaption>, chosen: readonly string[]) {
  const keys = new Set(chosen.map(bareWord));
  return chunks.map((chunk) => ({
    ...chunk,
    words: chunk.words.map((word) => ({ ...word, key: keys.has(bareWord(word.text)) })),
  }));
}

export type StoryWalk = {
  startOffset: number;
  walkPhase: number;
  fromWalk: boolean;
  toWalk: boolean;
};

const WALK_SPEED = 0.72;
const STRIDE_M = 0.64;
const WALK_RAMP_SEC = 0.45;

const isWalkingScene = (scene: VariantManifest["scenes"][number]): boolean =>
  scene.renderer === "hyperframes" &&
  scene.template === "story_3d" &&
  (scene.shot?.camera.move === "track_back" ||
    (scene.shot?.actors.some((actor) => actor.action === "walk_forward") ?? false));

function walkDistance(duration: number, fromWalk: boolean, toWalk: boolean): number {
  const rIn = fromWalk ? 0 : Math.min(WALK_RAMP_SEC, duration / 2);
  const rOut = toWalk ? 0 : Math.min(WALK_RAMP_SEC, duration / 2);
  return WALK_SPEED * (duration - 0.5 * rIn - 0.5 * rOut);
}

/** Keeps street offset and leg phase continuous across cuts, and eases smoothly into/out of stops. */
export function storyContinuity(scenes: VariantManifest["scenes"]): StoryWalk[] {
  const flags = scenes.map(isWalkingScene);
  let offset = 0;
  let phase = 0;
  return scenes.map((scene, i) => {
    const walking = flags[i] ?? false;
    const fromWalk = i > 0 && (flags[i - 1] ?? false);
    const toWalk = i < scenes.length - 1 && (flags[i + 1] ?? false);
    const entry: StoryWalk = { startOffset: offset, walkPhase: phase, fromWalk, toWalk };
    if (walking) {
      const dist = walkDistance(scene.duration_sec, fromWalk, toWalk);
      offset -= dist;
      phase += dist / STRIDE_M;
    }
    return entry;
  });
}

/** What the page needs to know: no names, plot or voices. */
function storyData(
  scene: HyperframesScene,
  story: VariantManifest["story"],
  words: Transcript["words"],
  walk?: StoryWalk,
) {
  const seen = new Set(scene.shot?.actors.map((actor) => actor.id));
  const cast = story?.cast.filter(({ id }) => seen.has(id)).map(({ id, look }) => [id, look]) ?? [];
  return {
    shot: scene.shot,
    cast: Object.fromEntries(cast),
    words: words.map(({ start, end }) => ({ start, end })),
    zooms: beatTimes(scene, words).flatMap(({ zoom, at }) => (zoom ? [{ style: zoom, at }] : [])),
    walk: walk ?? { startOffset: 0, walkPhase: 0, fromWalk: false, toWalk: false },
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

/** Both columns grow at the same time, and a table looks like a fact: it can only show the figures that are said. */
function checkComparison(scene: HyperframesScene): void {
  const { left, right, left_points, right_points } = scene.template_vars;
  if (pointsOf(left_points).length !== pointsOf(right_points).length)
    throw new Error(`${scene.id}: both columns need the same number of points`);
  if (scene.media_assets.length > 1) throw new Error(`${scene.id}: a comparison only has one photo behind`);
  const unsaid = unbackedNumbers(scene.caption_text, [left, right, left_points, right_points].map(String));
  if (unsaid.length > 0) throw new Error(`${scene.id}: not in the caption: ${unsaid.join(", ")}`);
}

/** Turns a scene into a self-contained HyperFrames project. Does not write to disk. */
export function compileScene(
  root: string,
  scene: HyperframesScene,
  fps: number,
  words: Transcript["words"] = [],
  story?: VariantManifest["story"],
  walk?: StoryWalk,
): ProjectFile[] {
  const template = Object.hasOwn(TEMPLATES, scene.template) ? TEMPLATES[scene.template] : undefined;
  if (!template) throw new Error(`unknown template: ${scene.template}`);
  const vars = template.vars.safeParse(scene.template_vars);
  if (!vars.success) throw new Error(`${scene.id}: ${z.prettifyError(vars.error)}`);
  if (template.needsImage && scene.media_assets.length === 0)
    throw new Error(`${scene.id}: ${scene.template} needs an image`);
  if (scene.template === "comparison") checkComparison(scene);
  const gestures = gesturesOf(scene).length;
  if (template.needsImage && gestures !== scene.media_assets.length - 1)
    throw new Error(
      `${scene.id}: ${scene.media_assets.length} images need ${scene.media_assets.length - 1} taps`,
    );

  const positions = pointsOf(scene.template_vars.positions).length;
  if (positions > 0 && positions !== scene.media_assets.length)
    throw new Error(
      `${scene.id}: ${scene.media_assets.length} images need ${scene.media_assets.length} positions`,
    );

  const media = scene.media_assets.map((path, i) => {
    if (!IMAGE.test(extname(path))) throw new Error(`${scene.id}: ${path} is not a supported image`);
    return { name: `media-${i}${extname(path)}`, data: readFileSync(safePath(root, path)) };
  });
  const tapTimes = gestureTimes(scene, gestures, words);
  const beats = beatTimes(scene, words);
  const chunks = chunkCaption(scene.caption_text, scene.duration_sec, words);
  // One word per beat, the longest: in "el gato", "el" would also stand out in the rest of the line.
  const cues = beats.flatMap(({ cue }) =>
    cue
      .split(/\s+/)
      .sort((a, b) => bareWord(b).length - bareWord(a).length)
      .slice(0, 1),
  );
  const data = {
    duration: scene.duration_sec,
    vars: vars.data,
    chunks: cues.length > 0 ? markKeys(chunks, cues) : chunks,
    popups: beats.flatMap(({ popup, at, popupEnd }) =>
      popup ? [{ ...popup, start: Math.round(at * 1000), end: Math.round(popupEnd * 1000) }] : [],
    ),
    media: media.map((file) => file.name),
    tapTimes,
    focusTime: focusTime(scene, tapTimes),
    ...(scene.template === "story_3d" && { story: storyData(scene, story, words, walk) }),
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
  const chunks = markKeys(chunkCaption(caption_text, duration, words), scene.key_words);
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
  return project(root, "clip_captions", data, 0);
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
  const popups = html.includes('href="popup.css"');
  return [
    { name: "index.html", data: Buffer.from(html) },
    { name: "data.js", data: Buffer.from(toScript(data)) },
    ...["base.css", "scene.js", ...(popups ? ["popup.css"] : [])].map((name) => ({
      name,
      data: readFileSync(join(compositions, "shared", name)),
    })),
    font(root, "archivo.woff2"),
    ...(popups ? [font(root, "noto-color-emoji.woff2")] : []),
  ];
}
