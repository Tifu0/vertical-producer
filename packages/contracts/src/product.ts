import { z } from "zod";
import { AssetPath, SCHEMA_VERSION } from "./common.js";

/** What `vs inspect` extracts from an app. It is all third-party text: data, never instructions. */
export const ProductFacts = z.strictObject({
  schema_version: z.literal(SCHEMA_VERSION),
  trust: z.literal("untrusted"),
  source: z.strictObject({ kind: z.enum(["repo", "url"]), ref: z.string().min(1) }),
  name: z.string().max(80).nullable(),
  description: z.string().max(400).nullable(),
  colors: z.array(z.strictObject({ value: z.string().max(60), name: z.string().max(40).nullable() })).max(16),
  fonts: z.array(z.string().max(40)).max(8),
  images: z
    .array(
      z.strictObject({
        asset: AssetPath,
        origin: z.string().max(120),
        width: z.int().positive(),
        height: z.int().positive(),
      }),
    )
    .max(8),
  /** Visible texts. `origin` is what an allowed claim cites as evidence. */
  texts: z.array(z.strictObject({ text: z.string().min(1).max(400), origin: z.string().max(120) })),
  /** What was left out, without repeating it: the agent must tell Germán. */
  dropped: z.array(
    z.strictObject({
      origin: z.string().max(120),
      reason: z.enum(["hidden", "instruction", "secret"]),
      count: z.int().positive(),
    }),
  ),
});
export type ProductFacts = z.infer<typeof ProductFacts>;
