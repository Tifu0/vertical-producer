import type { VariantManifest } from "@vs/contracts";
import { insertTexts } from "@vs/contracts";
import { z } from "zod";
import { applyOps } from "./patch.js";

const NON_TEXT_VARS = new Set(["taps", "focus", "positions", "allow_static"]);
const TEXTS =
  /^\/(scenes\/\d+\/(caption_text|tts_spoken_text|template_vars\/\w+|inserts|popups|key_words|hook_title|shot)|platform_copy\/(youtube\/(title|description)|instagram\/caption|tiktok\/caption|x\/text)|audio\/tts\/voice_id|story\/cast\/\d+\/voice_id)$/;

const isTextPath = (path: string) => {
  const match = /^\/scenes\/\d+\/template_vars\/(\w+)$/.exec(path);
  return !(match && NON_TEXT_VARS.has(match[1] ?? ""));
};

/** Path of each text and its English version. Nothing else can change, so the picture stays the approved one. */
export const Translation = z.record(
  z.string().regex(TEXTS, "only the texts and the voices can change").refine(isTextPath, {
    message: "only the texts and the voices can change",
  }),
  z.json(),
);
export type Translation = z.infer<typeof Translation>;

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Guarantees localization never changes timings, assets, values, camera, actors or props. */
function assertSamePicture(winner: VariantManifest, english: VariantManifest): void {
  const fail = (detail: string): never => {
    throw new Error(`the picture must stay unchanged during localization: ${detail}`);
  };
  winner.scenes.forEach((before, i) => {
    const after = english.scenes[i];
    if (!after || after.renderer !== before.renderer) fail(`scene ${i} renderer`);
    if (before.renderer === "clip" && after?.renderer === "clip") {
      const popupsSame =
        before.popups.length === after.popups.length &&
        before.popups.every(
          (p, n) => p.at_sec === after.popups[n]?.at_sec && p.emoji === after.popups[n]?.emoji,
        );
      if (!popupsSame) fail(`scene ${i} popups`);
      const insertsSame =
        before.inserts.length === after.inserts.length &&
        before.inserts.every((ins, n) => {
          const other = after.inserts[n];
          if (
            !other ||
            ins.kind !== other.kind ||
            ins.from_sec !== other.from_sec ||
            ins.to_sec !== other.to_sec
          )
            return false;
          if (ins.kind === "image" && other.kind === "image") return ins.asset === other.asset;
          if (ins.kind === "figure" && other.kind === "figure") return ins.trend === other.trend;
          if (ins.kind === "bars" && other.kind === "bars")
            return (
              ins.bars.length === other.bars.length &&
              ins.bars.every((b, k) => b.value === other.bars[k]?.value)
            );
          return false;
        });
      if (!insertsSame) fail(`scene ${i} inserts`);
      return;
    }
    if (before.renderer === "hyperframes" && after?.renderer === "hyperframes" && before.shot) {
      const [a, b] = [before.shot, after.shot];
      if (
        !b ||
        a.speaker !== b.speaker ||
        a.set !== b.set ||
        !sameJson(a.camera, b.camera) ||
        !sameJson(a.actors, b.actors) ||
        !sameJson(a.prop, b.prop) ||
        a.beats.length !== b.beats.length ||
        a.beats.some(
          (beat, n) => beat.zoom !== b.beats[n]?.zoom || beat.popup?.emoji !== b.beats[n]?.popup?.emoji,
        )
      )
        fail(`scene ${i} shot`);
    }
  });
}

/** Everything that somebody reads or hears, in the shape in which its translation is expected. */
export function textsOf({ scenes, story, platform_copy: copy }: VariantManifest): Translation {
  const speakers = new Set(scenes.map((s) => (s.renderer === "hyperframes" ? s.shot?.speaker : undefined)));
  const texts: Translation = {};
  scenes.forEach((scene, i) => {
    const add = (field: string, value: Translation[string]) => {
      texts[`/scenes/${i}/${field}`] = value;
    };
    add("caption_text", scene.caption_text);
    if (scene.renderer === "hyperframes") {
      add("tts_spoken_text", scene.tts_spoken_text);
      for (const [name, value] of Object.entries(scene.template_vars))
        if (typeof value === "string" && !NON_TEXT_VARS.has(name)) add(`template_vars/${name}`, value);
      if (scene.shot?.beats.length) add("shot", scene.shot as Translation[string]);
      return;
    }
    if (scene.hook_title) add("hook_title", scene.hook_title);
    if (scene.key_words.length > 0) add("key_words", scene.key_words);
    if (scene.popups.some((popup) => popup.text)) add("popups", scene.popups);
    if (scene.inserts.flatMap(insertTexts).length > 0) add("inserts", scene.inserts);
  });
  story?.cast.forEach(({ id, voice_id }, i) => {
    if (speakers.has(id)) texts[`/story/cast/${i}/voice_id`] = voice_id;
  });
  return {
    ...texts,
    "/platform_copy/youtube/title": copy.youtube.title,
    "/platform_copy/youtube/description": copy.youtube.description,
    "/platform_copy/instagram/caption": copy.instagram.caption,
    "/platform_copy/tiktok/caption": copy.tiktok.caption,
    "/platform_copy/x/text": copy.x.text,
  };
}

/** The English version of a winner. How long each voiced scene lasts is decided later, with its new voice. */
export function translate(winner: VariantManifest, texts: Translation, voiceId: string): VariantManifest {
  const checked = Translation.parse(texts);
  const missing = Object.keys(textsOf(winner)).filter((path) => !Object.hasOwn(checked, path));
  if (missing.length > 0) throw new Error(`without translation: ${missing.join(", ")}`);
  const { tts } = winner.audio;
  const base: VariantManifest = {
    ...winner,
    ...{ variant_id: `${winner.variant_id}_en`, version: 1, locale: "en", derived_from: winner.variant_id },
    audio: { ...winner.audio, tts: tts && { ...tts, voice_id: voiceId } },
  };
  const ops = Object.entries(checked).map(([path, value]) => ({
    ...{ op: "replace" as const, path, value, comment_id: "translation" },
  }));
  const english = applyOps(base, ops);
  assertSamePicture(winner, english);
  return english;
}
