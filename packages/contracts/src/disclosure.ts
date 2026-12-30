import { z } from "zod";

/** Hechos sobre el uso de IA. Se registran siempre, se etiquete o no. */
export const AiFact = z.enum([
  "script_or_copy",          // guion, títulos o ideas
  "stylized_graphics",       // gráficos o animación claramente no realistas
  "background_music",        // música instrumental de fondo
  "music_as_main_focus",     // la música generada es el centro del vídeo
  "ai_vocals",               // canción con voz generada
  "generic_synthetic_voice", // locución TTS que no imita a nadie
  "own_cloned_voice",        // clon de la voz del propio creador
  "photoreal_scene",         // escena realista que no ocurrió
  "altered_real_event",      // metraje real de un hecho o lugar, alterado
  "real_person_altered",     // persona real que parece decir o hacer algo que no hizo
]);
export type AiFact = z.infer<typeof AiFact>;

export const Disclosure = z.strictObject({
  youtube: z.boolean(),
  instagram: z.boolean(),
  tiktok: z.boolean(),
  x: z.boolean(),
  /** Aviso visible para el espectador por el Art. 50(4) del AI Act. */
  eu_visible_notice: z.boolean(),
});
export type Disclosure = z.infer<typeof Disclosure>;

const RULES: Record<keyof Disclosure, readonly AiFact[]> = {
  youtube: ["photoreal_scene", "altered_real_event", "real_person_altered", "music_as_main_focus"],
  instagram: [
    "photoreal_scene", "altered_real_event", "real_person_altered",
    "generic_synthetic_voice", "own_cloned_voice", "ai_vocals",
  ],
  tiktok: [
    "photoreal_scene", "altered_real_event", "real_person_altered",
    "generic_synthetic_voice", "own_cloned_voice", "ai_vocals",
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
