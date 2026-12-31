import { z } from "zod";
import { Id, SCHEMA_VERSION, Sha256 } from "./common.js";

/** The only things a review comment may touch. */
export const PATCHABLE =
  /^\/(scenes\/\d+(\/(duration_sec|caption_text|tts_spoken_text|template|template_vars\/\w+|media_assets|layout|crops|in_sec|out_sec|cuts|zooms|inserts|popups|key_words|hook_title|shot|sfx))?|scenes\/-|story\/(style|cast\/\d+\/voice_id)|audio\/(music_track|music_ducking|tts\/voice_id)|platform_copy\/(youtube\/(title|description)|instagram\/caption|tiktok\/caption|x\/text))$/;

const PatchPath = z.string().regex(PATCHABLE, "field cannot be edited from the review");

export const ReviewPatch = z
  .strictObject({
    schema_version: z.literal(SCHEMA_VERSION),
    review_id: z.string().min(1),
    variant_id: Id,
    base_version: z.int().min(1),
    /** Optimistic lock: the patch is rejected if the manifest has changed. */
    base_manifest_sha256: Sha256,
    ops: z
      .array(
        z.discriminatedUnion("op", [
          z.strictObject({
            op: z.literal("replace"),
            path: PatchPath,
            value: z.json(),
            comment_id: z.string(),
          }),
          z.strictObject({ op: z.literal("add"), path: PatchPath, value: z.json(), comment_id: z.string() }),
          z.strictObject({ op: z.literal("remove"), path: PatchPath, comment_id: z.string() }),
        ]),
      )
      .max(50),
    unresolved: z.array(z.strictObject({ comment_id: z.string(), question: z.string().min(3) })).default([]),
  })
  .refine((p) => p.ops.length + p.unresolved.length > 0, "empty patch");
export type ReviewPatch = z.infer<typeof ReviewPatch>;
