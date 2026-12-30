import { z } from "zod";
import { Id, SCHEMA_VERSION, Sha256 } from "./common.js";

/** Lo único que un comentario de revisión puede tocar. */
export const PATCHABLE =
  /^\/(scenes\/\d+(\/(duration_sec|caption_text|tts_spoken_text|template|template_vars\/\w+|media_assets|layout|crops|in_sec|out_sec|sfx))?|scenes\/-|audio\/(music_track|music_ducking|tts\/voice_id)|platform_copy\/(youtube\/(title|description)|instagram\/caption|tiktok\/caption|x\/text))$/;

const PatchPath = z.string().regex(PATCHABLE, "campo no editable desde la revisión");

export const ReviewPatch = z
  .strictObject({
    schema_version: z.literal(SCHEMA_VERSION),
    review_id: z.string().min(1),
    variant_id: Id,
    base_version: z.int().min(1),
    /** Bloqueo optimista: el parche se rechaza si el manifiesto ha cambiado. */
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
  .refine((p) => p.ops.length + p.unresolved.length > 0, "parche vacío");
export type ReviewPatch = z.infer<typeof ReviewPatch>;
