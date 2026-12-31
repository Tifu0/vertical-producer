import { z } from "zod";

export const SCHEMA_VERSION = "1.0" as const;
export const Id = z.string().regex(/^[a-z]+_[a-z0-9_]{3,60}$/);
export const Sha256 = z.string().regex(/^[a-f0-9]{64}$/);
export const Locale = z.enum(["es", "en"]);
export type Locale = z.infer<typeof Locale>;
export const Platform = z.enum(["youtube", "instagram", "tiktok", "x"]);
export const Mode = z.enum(["source_clip", "zero_source", "story"]);
export const Archetype = z.enum([
  "active_clip",
  "app_demo",
  "broll_kinetic",
  "comparison",
  "hybrid",
  "story_3d",
]);
/** Basis on which someone else's video may be used. */
export const Rights = z.enum(["own", "licensed", "permission"]);
export type Rights = z.infer<typeof Rights>;
export const UtcDate = z.iso.datetime({ offset: false });

/** Relative path inside workspace/ or assets/. No "..", no root and no drive. */
export const AssetPath = z
  .string()
  .regex(/^(workspace|assets)\/[\w./-]+$/)
  .refine((p) => !p.split("/").includes(".."), "path outside the workspace");

/** X and other networks also link bare domains, such as "miapp.com". */
export const URL_LIKE = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|es|io|app|dev|net|org|ai|co|me|gg|ly|tv)\b)/i;

/** Spoken text cannot contain digits or symbols: they are written out as words. */
export const SpokenText = z
  .string()
  .min(1)
  .max(600)
  .refine((t) => !/[0-9€$%&@#/\\]/.test(t), "normalize digits, symbols and dates to words");

/**
 * `punch` gets close at once, `push` little by little and `hit` adds a shake, a flash and a boom: it is for the two
 * or three strongest moments.
 */
export const ZoomStyle = z.enum(["punch", "push", "hit"]);

/** Figure or emoji that jumps in when it is spoken, such as "-50 %" or 🔥. */
export const POPUP_CONTENT = {
  text: z.string().min(1).max(12).nullable().default(null),
  emoji: z
    .string()
    .max(12)
    .regex(/^\p{Extended_Pictographic}(\p{Extended_Pictographic}|\p{Emoji_Modifier}|\u200d|\ufe0f)*$/u)
    .nullable()
    .default(null),
};
export const hasContent = (p: { text: string | null; emoji: string | null }) =>
  p.text !== null || p.emoji !== null;
export const NO_CONTENT = "needs a text or an emoji";

/** A word without its punctuation or capitals: "€17.400," and "17.400" are the same. */
export const bareWord = (word: string) => word.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
