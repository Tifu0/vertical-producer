import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { type CampaignBrief, QA_CHECKS, QAReport, type VariantManifest } from "@vs/contracts";
import type { Transcript } from "../audio/transcribe.js";
import { ffmpegVersion } from "../ffmpeg.js";
import { safePath } from "../paths.js";
import type { Check } from "./check.js";
import { containerChecks } from "./container.js";
import { contentChecks } from "./content.js";
import { frameChecks, type Range } from "./frames.js";
import { loudnessChecks } from "./loudness.js";
import { paceCheck } from "./pace.js";
import { safeZoneCheck } from "./safe-zone.js";
import { contactSheet } from "./sheet.js";

/** Ranges where the manifest allows the picture not to move. */
function staticRanges(manifest: VariantManifest): Range[] {
  let at = 0;
  return manifest.scenes.flatMap((scene) => {
    const range = { start: at, end: at + scene.duration_sec };
    at = range.end;
    return scene.renderer === "hyperframes" && scene.template_vars.allow_static === true ? [range] : [];
  });
}

/** Checks that only look at the video file. */
export function inspectVideo(root: string, mp4: string, manifest: VariantManifest): Check[] {
  const file = safePath(root, mp4);
  const { duration, checks } = containerChecks(file);
  return [...checks, ...loudnessChecks(file), ...frameChecks(file, duration, staticRanges(manifest))];
}

export async function qualityReport(
  root: string,
  mp4: string,
  manifest: VariantManifest,
  brief: CampaignBrief | null,
  sceneWords?: Readonly<Record<string, Transcript["words"]>>,
): Promise<QAReport> {
  const file = safePath(root, mp4);
  const found = [
    ...inspectVideo(root, mp4, manifest),
    ...contentChecks(root, manifest, brief),
    paceCheck(root, manifest, sceneWords),
    await safeZoneCheck(root, manifest, sceneWords),
  ];
  const sheet = `${mp4}.sheet.jpg`;
  contactSheet(file, Number(found.find((c) => c.id === "duration")?.measured), safePath(root, sheet));
  const hash = createHash("sha256");
  await pipeline(createReadStream(file), hash);
  return QAReport.parse({
    schema_version: "1.0",
    variant_id: manifest.variant_id,
    version: manifest.version,
    mp4_sha256: hash.digest("hex"),
    ffmpeg_version: ffmpegVersion(),
    created_at: new Date().toISOString(),
    checks: QA_CHECKS.flatMap((id) => found.filter((c) => c.id === id)),
    verdict: found.some((c) => c.status === "fail") ? "fail" : "pass",
    contact_sheet: sheet,
  });
}
