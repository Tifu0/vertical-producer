import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type Fetch, fileSql, importKey, newKey, restSql, type Sql } from "@vs/publisher";
import { z } from "zod";
import { migrate, migrations, openDatabase } from "../db.js";
import { workspaceDir } from "../paths.js";
import type { Secrets } from "./secrets.js";

/** Nothing here is secret: it says where the cloud is. The token is in the credential store. */
export const CloudConfig = z.strictObject({
  account_id: z.string().regex(/^[a-f0-9]{32}$/),
  database_id: z.uuid(),
  /** `null` without R2, which asks for a card. Then the PC publishes on Instagram and TikTok. */
  bucket: z
    .string()
    .regex(/^[a-z0-9-]{3,63}$/)
    .nullable(),
  worker_url: z.url({ protocol: /^https$/ }),
});
export type CloudConfig = z.infer<typeof CloudConfig>;

export const cloudPath = (root: string) => join(workspaceDir(root), "cloud.json");
export const localQueuePath = (root: string) => join(workspaceDir(root), "publish.db");

export function readCloud(root: string): CloudConfig | null {
  const path = cloudPath(root);
  return existsSync(path) ? CloudConfig.parse(JSON.parse(readFileSync(path, "utf8"))) : null;
}

export type Store = { sql: Sql; cloud: CloudConfig | null; close: () => void };

/** The accounts and the queue: in D1 or, until there is a Cloudflare account, in a file with the same tables. */
export async function openStore(root: string, secrets: Secrets, fetch: Fetch): Promise<Store> {
  const cloud = readCloud(root);
  if (cloud) {
    const apiToken = await secrets.get("cloudflare-token");
    if (!apiToken) throw new Error("the Cloudflare token is missing: use vs cloud connect");
    const at = { accountId: cloud.account_id, databaseId: cloud.database_id, apiToken };
    return { sql: restSql(fetch, at), cloud, close: () => {} };
  }
  const db = openDatabase(localQueuePath(root));
  migrate(db, migrations("cloud"));
  return { sql: fileSql(db), cloud, close: () => db.close() };
}

/** Created the first time. If it is lost, the accounts have to be connected again. */
export async function tokenKey(secrets: Secrets): Promise<CryptoKey> {
  const known = await secrets.get("token-key");
  if (known) return importKey(known);
  const key = newKey();
  await secrets.set("token-key", key);
  return importKey(key);
}
