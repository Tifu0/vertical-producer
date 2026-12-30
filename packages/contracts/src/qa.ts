import { z } from "zod";
import { Id, SCHEMA_VERSION, Sha256 } from "./common.js";

export const QA_CHECKS = [
  "manifest_valid",
  "resolution",
  "fps",
  "video_codec",
  "pixel_format",
  "audio_codec",
  "duration",
  "file_size",
  "moov_first",
  "no_edit_list",
  "loudness",
  "true_peak",
  "black_frames",
  "frozen_frames",
  "silence",
  "visual_pace",
  "safe_zone",
  "banned_words",
  "no_url_in_x",
  "claims_backed",
  "asset_licenses",
  "disclosure",
] as const;

export const QAReport = z
  .strictObject({
    schema_version: z.literal(SCHEMA_VERSION),
    variant_id: Id,
    version: z.int().min(1),
    mp4_sha256: Sha256,
    ffmpeg_version: z.string(),
    created_at: z.iso.datetime(),
    checks: z.array(
      z.strictObject({
        id: z.enum(QA_CHECKS),
        status: z.enum(["pass", "fail", "warn"]),
        measured: z.union([z.string(), z.number(), z.boolean()]).nullable(),
        expected: z.string(),
        at_sec: z.number().nullable(),
      }),
    ),
    verdict: z.enum(["pass", "fail"]),
    contact_sheet: z.string(),
  })
  .superRefine((r, ctx) => {
    const seen = new Set(r.checks.map((c) => c.id));
    const missing = QA_CHECKS.filter((c) => !seen.has(c));
    if (missing.length)
      ctx.addIssue({ code: "custom", path: ["checks"], message: `missing: ${missing.join(", ")}` });
    const shouldFail = r.checks.some((c) => c.status === "fail");
    if (shouldFail !== (r.verdict === "fail"))
      ctx.addIssue({ code: "custom", path: ["verdict"], message: "does not agree with the checks" });
  });
export type QAReport = z.infer<typeof QAReport>;
