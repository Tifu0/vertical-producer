import { randomBytes } from "node:crypto";
import { statSync } from "node:fs";
import type { CampaignBrief, PublishJob } from "@vs/contracts";
import type { Row } from "@vs/publisher";
import { safePath } from "../paths.js";
import type { StoredVariant } from "../review/variants.js";
import type { CloudConfig } from "./store.js";

/** 128 random bits: nobody finds the address of a video before its time. */
const newMediaKey = () => `m/${randomBytes(16).toString("hex")}.mp4`;

/** What v2 will compare. */
export const creativeTags = ({ manifest }: StoredVariant) => ({
  hook_strategy: manifest.hook_strategy,
  visual_archetype: manifest.visual_archetype,
  mode: manifest.mode,
  locale: manifest.locale,
});

type Plan = {
  root: string;
  variant: StoredVariant;
  platforms: CampaignBrief["target_platforms"];
  accounts: readonly Row[];
  at: Date;
  cloud: CloudConfig | null;
};

/** One job per platform of the brief that has an account. The rest are named, so that nobody expects them. */
export function planJobs({ root, variant, platforms, accounts, at, cloud }: Plan) {
  const { manifest, report, mp4 } = variant;
  const copy = manifest.platform_copy;
  const duration = manifest.scenes.reduce((sum, s) => sum + s.duration_sec, 0);
  const media = {
    sha256: report.mp4_sha256,
    bytes: statSync(safePath(root, mp4)).size,
    duration_sec: duration,
  };
  const missing: string[] = [];
  let sharedCloudKey: string | null = null;
  const jobs = platforms.flatMap((platform): PublishJob[] => {
    const own = accounts.filter((account) => account.platform === platform);
    const [account] = own;
    if (!account) {
      missing.push(platform);
      return [];
    }
    // YouTube and Instagram penalize the same file in two accounts.
    if (own.length > 1)
      throw new Error(`there are ${own.length} active ${platform} accounts: pause all but one`);
    const base = {
      ...{ schema_version: "1.0" as const, job_id: `job_${randomBytes(6).toString("hex")}` },
      ...{ variant_id: variant.id, social_account_id: String(account.id), scheduled_at: at.toISOString() },
      ...{ media, ai_label: manifest.compliance.disclosure[platform] },
    };
    if (platform === "youtube")
      return [
        {
          ...{ ...base, platform, executor: "local", local_path: mp4, made_for_kids: false },
          ...copy.youtube,
        },
      ];
    if (platform === "x") return [{ ...base, platform, executor: "manual", text: copy.x.text }];
    const executor = account.publish_mode === "manual" ? "manual" : cloud?.bucket ? "cloud" : "local";
    // Cloud jobs for the same variant share one R2 object; TikTok local uses FILE_UPLOAD directly.
    const needsUrl = executor === "cloud" || (executor === "local" && platform === "instagram");
    let r2_key: string | null = null;
    if (needsUrl) {
      if (executor === "cloud") {
        sharedCloudKey = sharedCloudKey ?? newMediaKey();
        r2_key = sharedCloudKey;
      } else r2_key = newMediaKey();
    }
    if (platform === "tiktok")
      return [{ ...base, platform, executor, r2_key, suggested_caption: copy.tiktok.caption }];
    return [{ ...base, platform, executor, r2_key, caption: copy.instagram.caption, share_to_feed: true }];
  });
  return { jobs, missing };
}
