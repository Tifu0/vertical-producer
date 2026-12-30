import { z } from "zod";

/** Facts about AI use. Always recorded, whether or not a label is applied. */
export const AiFact = z.enum([
  "script_or_copy", // script, titles or ideas
  "stylized_graphics", // clearly unrealistic graphics or animation
  "background_music", // instrumental background music
  "music_as_main_focus", // the generated music is the focus of the video
  "ai_vocals", // song with a generated voice
  "generic_synthetic_voice", // TTS voiceover that imitates nobody
  "own_cloned_voice", // clone of the creator's own voice
  "photoreal_scene", // realistic scene that never happened
  "altered_real_event", // altered real footage of an event or place
  "real_person_altered", // real person who appears to say or do something they did not
]);
export type AiFact = z.infer<typeof AiFact>;

export const Disclosure = z.strictObject({
  youtube: z.boolean(),
  instagram: z.boolean(),
  tiktok: z.boolean(),
  x: z.boolean(),
  /** Notice visible to the viewer, required by Art. 50(4) of the AI Act. */
  eu_visible_notice: z.boolean(),
});
export type Disclosure = z.infer<typeof Disclosure>;

const RULES: Record<keyof Disclosure, readonly AiFact[]> = {
  youtube: ["photoreal_scene", "altered_real_event", "real_person_altered", "music_as_main_focus"],
  instagram: [
    "photoreal_scene",
    "altered_real_event",
    "real_person_altered",
    "generic_synthetic_voice",
    "own_cloned_voice",
    "ai_vocals",
  ],
  tiktok: [
    "photoreal_scene",
    "altered_real_event",
    "real_person_altered",
    "generic_synthetic_voice",
    "own_cloned_voice",
    "ai_vocals",
  ],
  x: ["photoreal_scene", "altered_real_event", "real_person_altered"],
  eu_visible_notice: ["photoreal_scene", "altered_real_event", "real_person_altered", "own_cloned_voice"],
};

export function decideDisclosure(facts: readonly AiFact[]): Disclosure {
  const hit = (k: keyof Disclosure) => RULES[k].some((f) => facts.includes(f));
  return {
    youtube: hit("youtube"),
    instagram: hit("instagram"),
    tiktok: hit("tiktok"),
    x: hit("x"),
    eu_visible_notice: hit("eu_visible_notice"),
  };
}
