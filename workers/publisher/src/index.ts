import { PublishJob } from "@vs/contracts";
import {
  type ApiPlatform,
  accessToken,
  bindingSql,
  type D1,
  importKey,
  type Runner,
  redact,
  renew,
  runOne,
  type Sql,
} from "@vs/publisher";
import { type Bucket, serveMedia } from "./media.js";
import { PAGES } from "./pages.js";

type Env = {
  DB: D1;
  /** Missing if R2 is not enabled. */
  MEDIA?: Bucket;
  TOKEN_KEY: string;
  PUBLIC_URL: string;
  TIKTOK_CLIENT_ID?: string;
  TIKTOK_CLIENT_SECRET?: string;
  /** The code with which TikTok checks that this address is ours. */
  TIKTOK_SITE_CODE?: string;
};

const EVERY_MINUTE = "* * * * *";
const DAY_MS = 24 * 3_600_000;
/** Longer than any request, shorter than what anyone would wait. */
const LEASE_MS = 2 * 60_000;

async function runnerOf(env: Env): Promise<Runner> {
  const { TIKTOK_CLIENT_ID: id, TIKTOK_CLIENT_SECRET: secret } = env;
  const web = (url: string, init?: RequestInit) => fetch(url, init);
  const client = (platform: ApiPlatform) => (platform === "tiktok" && id && secret ? { id, secret } : null);
  return {
    ...{ sql: bindingSql(env.DB), key: await importKey(env.TOKEN_KEY), fetch: web },
    ...{ now: () => new Date(), random: Math.random },
    ...{ executor: "cloud", owner: crypto.randomUUID(), leaseMs: LEASE_MS },
    renew: (platform, refresh) => renew(web, platform, client(platform), refresh, new Date()),
    mediaUrl: async (job) => ("r2_key" in job && job.r2_key ? `${env.PUBLIC_URL}/${job.r2_key}` : null),
    media: () => Promise.reject(new Error("the cloud only publishes from an address")),
  };
}

const keyOf = (row: Record<string, unknown>): string | null => {
  const job = PublishJob.parse(JSON.parse(String(row.payload_json)));
  return "r2_key" in job && job.r2_key ? job.r2_key : null;
};

/**
 * Videos that no job needs any more. Taken-over local jobs still count (their file may be in R2), and a key
 * shared across platforms stays until every referencing job is stale.
 */
export async function staleMedia(sql: Sql, now: Date): Promise<string[]> {
  const params = {
    since: new Date(now.getTime() - 9 * DAY_MS).toISOString(),
    until: new Date(now.getTime() - DAY_MS).toISOString(),
  };
  const stalePredicate = `(status = 'cancelled'
    OR (status = 'published' AND published_at < :until)
    OR (status = 'inbox_sent' AND COALESCE(inbox_sent_at, next_attempt_at) < :until))`;
  const stale = await sql(
    `SELECT payload_json FROM publish_jobs WHERE created_at > :since AND ${stalePredicate}`,
    params,
  );
  const kept = await sql(
    `SELECT payload_json FROM publish_jobs WHERE created_at > :since AND NOT ${stalePredicate}`,
    params,
  );
  const inUse = new Set(kept.flatMap((row) => keyOf(row) ?? []));
  return [...new Set(stale.flatMap((row) => keyOf(row) ?? []))].filter((key) => !inUse.has(key));
}

async function daily(env: Env): Promise<void> {
  const runner = await runnerOf(env);
  const accounts = await runner.sql(
    "SELECT id FROM social_accounts WHERE platform = 'instagram' AND publish_mode = 'official_api' AND status = 'active'",
  );
  for (const { id } of accounts)
    await accessToken(runner, String(id)).catch((error: Error) =>
      console.error(`${id}: ${redact(error.message)}`),
    );
  const keys = await staleMedia(runner.sql, new Date());
  if (env.MEDIA && keys.length > 0) await env.MEDIA.delete(keys);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method !== "GET" && request.method !== "HEAD")
      return new Response("method not allowed", { status: 405, headers: { allow: "GET, HEAD" } });
    const { pathname } = new URL(request.url);
    const code = env.TIKTOK_SITE_CODE;
    if (code && pathname === `/m/tiktok${code}.txt`)
      return new Response(`tiktok-developers-site-verification=${code}`);
    const media = env.MEDIA ? await serveMedia(request, env.MEDIA) : null;
    if (media) return media;
    const page = PAGES[pathname];
    if (!page) return new Response("not found", { status: 404 });
    return new Response(page, { headers: { "content-type": "text/html; charset=utf-8" } });
  },

  /** One step of one job at a time: the free plan gives 10 ms of CPU. */
  async scheduled({ cron }: { cron: string }, env: Env): Promise<void> {
    try {
      if (cron !== EVERY_MINUTE) return await daily(env);
      const outcome = await runOne(await runnerOf(env));
      if (outcome) console.log(`${outcome.id} ${outcome.platform} ${outcome.result}`);
    } catch (error) {
      console.error(redact((error as Error).message));
    }
  },
};
