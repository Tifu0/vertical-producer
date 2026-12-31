import { z } from "zod";
import { Archetype, Id, Locale, Platform, Rights, SCHEMA_VERSION } from "./common.js";
import { StoryIdea } from "./story.js";

const Base = z.strictObject({
  schema_version: z.literal(SCHEMA_VERSION),
  campaign_id: Id,
  profile_id: Id,
  title: z.string().min(3).max(120),
  objective: z.enum(["repurpose", "app_promo", "organic_growth", "lead_gen"]),
  audience: z.string().min(3).max(400),
  cta: z.string().max(80).nullable(),
  primary_locale: Locale.default("es"),
  derived_locales: z.array(Locale).default(["en"]),
  target_platforms: z.array(Platform).min(1),
  allowed_archetypes: z.array(Archetype).min(1),
  duration_sec: z.strictObject({ min: z.number().min(5), max: z.number().max(180) }),
  banned_words: z.array(z.string().min(1)).default([]),
  /** The only claims that may be made about a product. */
  allowed_claims: z
    .array(z.strictObject({ id: Id, text: z.string().min(3).max(200), evidence: z.string().min(3) }))
    .default([]),
  attribution_code: z
    .string()
    .regex(/^[a-z0-9-]{3,40}$/)
    .nullable()
    .default(null),
});

export const CampaignBrief = z
  .discriminatedUnion("mode", [
    Base.extend({
      mode: z.literal("source_clip"),
      source: z.strictObject({
        kind: z.enum(["file", "url"]),
        ref: z.string().min(3),
        rights: Rights,
        rights_note: z.string().max(300).nullable(),
      }),
    }),
    Base.extend({
      mode: z.literal("zero_source"),
      product: z.strictObject({
        kind: z.enum(["topic", "repo", "url"]),
        ref: z.string().min(3),
        capture_origins: z.array(z.url({ protocol: /^https?$/ })).default([]),
        /** `false` only for a topic that offers nothing, such as a curiosity. */
        sells: z.boolean().default(true),
      }),
    }),
    Base.extend({ mode: z.literal("story"), story: StoryIdea }),
  ])
  .superRefine((b, ctx) => {
    if (b.duration_sec.min > b.duration_sec.max)
      ctx.addIssue({ code: "custom", path: ["duration_sec"], message: "min exceeds max" });
    if (b.derived_locales.includes(b.primary_locale))
      ctx.addIssue({ code: "custom", path: ["derived_locales"], message: "repeats the primary language" });
    if (b.mode === "source_clip" && b.source.rights !== "own" && !b.source.rights_note)
      ctx.addIssue({
        code: "custom",
        path: ["source", "rights_note"],
        message: "explain the license or permission",
      });
    const product = b.mode === "zero_source" ? b.product : null;
    if (product && product.kind !== "topic" && !product.sells)
      ctx.addIssue({
        code: "custom",
        path: ["product", "sells"],
        message: "an app or a website is a product",
      });
    const promotes = b.objective === "app_promo" || b.objective === "lead_gen" || product?.sells;
    if (promotes && b.allowed_claims.length === 0)
      ctx.addIssue({
        code: "custom",
        path: ["allowed_claims"],
        message: "a promotion needs verified claims",
      });
  });
export type CampaignBrief = z.infer<typeof CampaignBrief>;
