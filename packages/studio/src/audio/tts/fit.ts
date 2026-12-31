import { type VariantManifest, voiceOf } from "@vs/contracts";
import { mediaDuration } from "../../ffmpeg.js";
import type { narrate } from "./narrate.js";

/** Room to breathe after each voice, matching originals and localizations. */
const AFTER_VOICE_SEC = 0.4;

/** Updates each voiced scene's duration and SFX offsets to match its synthesized voice. */
export async function fitToVoice(
  root: string,
  manifest: VariantManifest,
  voice: typeof narrate,
): Promise<VariantManifest> {
  const { tts } = manifest.audio;
  const narrated = manifest.scenes.filter((scene) => scene.renderer === "hyperframes");
  if (!tts || narrated.length === 0) return manifest;
  const lines = narrated.map((scene) => ({
    ...{ text: scene.tts_spoken_text, voiceId: voiceOf(manifest, scene), locale: manifest.locale },
  }));
  const takes = await voice(root, tts.engine, lines);
  const lasts = new Map(takes.map(({ wav }, i) => [narrated[i]?.id, mediaDuration(wav) + AFTER_VOICE_SEC]));
  return {
    ...manifest,
    scenes: manifest.scenes.map((scene) => {
      const duration_sec = Math.ceil((lasts.get(scene.id) ?? scene.duration_sec) * 10 - 1e-9) / 10;
      const scale = duration_sec / scene.duration_sec;
      if (!lasts.has(scene.id)) return scene;
      return {
        ...scene,
        duration_sec,
        sfx: scene.sfx.map((cue) => ({ ...cue, offset_sec: Math.round(cue.offset_sec * scale * 100) / 100 })),
      };
    }),
  };
}
