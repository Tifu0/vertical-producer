import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import type { PublishJob } from "@vs/contracts";
import { HASH, instagramJob } from "../../contracts/test/fixtures.js";
import {
  bindingSql,
  type D1,
  type Fetch,
  fileSql,
  importKey,
  newKey,
  type Row,
  type Runner,
  restSql,
  type Sql,
  seal,
} from "../src/index.js";
import { VIDEO } from "./platforms.js";

export const START = new Date("2026-12-31T10:00:00Z");
export const at = (minutes: number) => new Date(START.getTime() + minutes * 60_000);
export const DECOY = "decoy-token-1234567890";

/** The clock only moves when the test says so. */
export class Clock {
  time = START;
  now = () => this.time;
  advance = (minutes: number) => {
    this.time = new Date(this.time.getTime() + minutes * 60_000);
  };
}

export function database(): DatabaseSync {
  const folder = fileURLToPath(new URL("../../contracts/migrations/cloud/", import.meta.url));
  const db = new DatabaseSync(":memory:");
  for (const file of readdirSync(folder).sort()) db.exec(readFileSync(`${folder}/${file}`, "utf8"));
  return db;
}

/** The two connections to D1, each over a real SQLite. */
export const connections: Record<string, (db: DatabaseSync) => Sql> = {
  binding: (db) => {
    const d1: D1 = {
      prepare: (sql) => ({
        bind: (...values) => ({ all: async () => ({ results: db.prepare(sql).all(...values) as Row[] }) }),
      }),
    };
    return bindingSql(d1);
  },
  rest: (db) => {
    const fetch: Fetch = async (_url, init) => {
      const { sql, params } = JSON.parse(String(init?.body));
      try {
        return Response.json({ success: true, result: [{ results: db.prepare(sql).all(...params) }] });
      } catch (error) {
        return Response.json(
          { success: false, errors: [{ message: (error as Error).message }] },
          { status: 400 },
        );
      }
    };
    return restSql(fetch, { accountId: "a", databaseId: "d", apiToken: "t" });
  },
  file: fileSql,
};

export type ApiPlatform = "youtube" | "instagram" | "tiktok";

export async function addAccount(
  sql: Sql,
  key: CryptoKey,
  platform: ApiPlatform,
  expires = "2027-06-01T00:00:00Z",
) {
  const id = `acc_${platform}`;
  const tokens = { access: DECOY, refresh: DECOY, accessExpiresAt: expires, refreshExpiresAt: null };
  await sql(
    `INSERT INTO social_accounts(id, profile_id, platform, locale, publish_mode, external_account_id, handle,
       access_token_enc, refresh_token_enc, access_expires_at, refresh_expires_at)
     VALUES (:id, 'prof_a11', :platform, 'es', :mode, 'ext_1', '@x', :access, :refresh, :access_expires_at,
       :refresh_expires_at)`,
    {
      id,
      platform,
      mode: platform === "tiktok" ? "tiktok_inbox" : "official_api",
      ...(await seal(key, id, tokens)),
    },
  );
  return id;
}

export function jobFor(platform: ApiPlatform, minutes = 60): PublishJob {
  const { caption: _, share_to_feed: __, r2_key, ...base } = instagramJob();
  const common = {
    ...base,
    ...{ job_id: `job_${platform}`, platform, social_account_id: `acc_${platform}`, executor: "local" },
    scheduled_at: at(minutes).toISOString(),
    media: { sha256: HASH, bytes: VIDEO.length, duration_sec: 9 },
  };
  if (platform === "instagram") return { ...common, r2_key, caption: "hola", share_to_feed: true };
  if (platform === "tiktok") return { ...common, r2_key: null, suggested_caption: "hola" };
  return { ...common, local_path: "x.mp4", title: "t", description: "d", made_for_kids: false };
}

export async function runnerFor(sql: Sql, fetch: Fetch, clock: Clock, owner = "w1"): Promise<Runner> {
  return {
    ...{ sql, fetch, owner, now: clock.now, random: () => 0.5, executor: "local", leaseMs: 5 * 60_000 },
    key: await sharedKey,
    renew: () => Promise.reject(new Error("no token should be renewed here")),
    mediaUrl: async (job) => (job.platform === "instagram" ? "https://media.example/m/a.mp4" : null),
    media: async () => ({ size: VIDEO.length, read: async (from, to) => VIDEO.slice(from, to) }),
  };
}
export const sharedKey = importKey(newKey());
