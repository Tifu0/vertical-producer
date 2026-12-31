import { z } from "zod";
import { Id, SCHEMA_VERSION, Sha256, UtcDate } from "./common.js";

const Media = z.strictObject({
  sha256: Sha256,
  bytes: z.int().positive().max(300_000_000),
  duration_sec: z.number().min(3).max(180),
});
/** 128 random bits: the public URL cannot be guessed. */
const R2Key = z.string().regex(/^m\/[a-f0-9]{32}\.mp4$/);

const JobBase = z.strictObject({
  schema_version: z.literal(SCHEMA_VERSION),
  job_id: Id,
  variant_id: Id,
  social_account_id: Id,
  scheduled_at: UtcDate,
  media: Media,
  ai_label: z.boolean(),
});

export const PublishJob = z.discriminatedUnion("platform", [
  JobBase.extend({
    platform: z.literal("youtube"),
    executor: z.literal("local"),
    local_path: z.string().min(1),
    title: z.string().min(1).max(100),
    description: z.string().max(5000),
    made_for_kids: z.literal(false),
  }),
  JobBase.extend({
    platform: z.literal("instagram"),
    executor: z.enum(["cloud", "local", "manual"]),
    r2_key: R2Key.nullable(),
    caption: z.string().max(2200),
    share_to_feed: z.boolean(),
  }),
  JobBase.extend({
    platform: z.literal("tiktok"),
    executor: z.enum(["cloud", "local", "manual"]),
    r2_key: R2Key.nullable(),
    suggested_caption: z.string().max(2200),
  }),
  JobBase.extend({
    platform: z.literal("x"),
    executor: z.literal("manual"),
    text: z.string().min(1).max(280),
  }),
]);
export type PublishJob = z.infer<typeof PublishJob>;

/** A variant is published at most once per account, even if it is rescheduled. */
export const idempotencyKey = (j: Pick<PublishJob, "social_account_id" | "variant_id">) =>
  `${j.social_account_id}:${j.variant_id}`;
