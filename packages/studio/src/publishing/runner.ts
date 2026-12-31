import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { hostname } from "node:os";
import type { PublishJob } from "@vs/contracts";
import { type ApiPlatform, type Fetch, type Runner, renew } from "@vs/publisher";
import { withDatabase } from "../db.js";
import { safePath } from "../paths.js";
import { assertSameVideo, variantById } from "../review/variants.js";
import { clientOf } from "./accounts.js";
import type { Secrets } from "./secrets.js";
import { type Store, tokenKey } from "./store.js";
import { openTunnel, serveVideos } from "./tunnel.js";

/** An upload over a home connection can take this long. */
const LEASE_MS = 40 * 60_000;

/** The video of a job, if it is still the one that Germán approved. */
export function videoOf(root: string, job: PublishJob): string {
  const variant = withDatabase(root, (db) => variantById(db, job.variant_id));
  if (variant.report.mp4_sha256 !== job.media.sha256)
    throw new Error(`${job.variant_id} is another video now`);
  assertSameVideo(root, variant);
  return safePath(root, variant.mp4);
}

type Tools = { secrets: Secrets; fetch: Fetch; now: () => Date };

/** Publishes from this PC. The tunnel is only opened if Instagram asks for an address. */
export async function localRunner(root: string, { sql }: Store, { secrets, fetch, now }: Tools) {
  let opening: Promise<{ url: string; add: (key: string, file: string) => void }> | null = null;
  const closing: (() => void)[] = [];
  const open = async () => {
    const server = await serveVideos();
    closing.push(server.close);
    const tunnel = await openTunnel(server.port);
    closing.push(tunnel.close);
    return { url: tunnel.url, add: server.add };
  };
  const runner: Runner = {
    ...{ sql, fetch, now, random: Math.random, executor: "local", leaseMs: LEASE_MS },
    owner: `${hostname()}-${randomUUID()}`,
    key: await tokenKey(secrets),
    renew: async (platform: ApiPlatform, refresh: string) =>
      renew(fetch, platform, await clientOf(secrets, platform), refresh, now()),
    mediaUrl: async (job) => {
      // TikTok only downloads from addresses that were verified before.
      if (job.platform !== "instagram" || !job.r2_key) return null;
      opening ??= open();
      const { url, add } = await opening;
      add(job.r2_key, videoOf(root, job));
      return `${url}/${job.r2_key}`;
    },
    media: async (job) => {
      const data = new Uint8Array(readFileSync(videoOf(root, job)));
      return { size: data.length, read: async (from, to) => data.slice(from, to) };
    },
  };
  return {
    runner,
    close: () => {
      for (const job of closing.reverse()) job();
    },
  };
}
