import { spawnSync } from "node:child_process";
import { existsSync, renameSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  decrypt,
  encrypt,
  type Fetch,
  fileSql,
  importKey,
  newKey,
  placeOf,
  type Row,
  restSql,
  type Sql,
  TOKEN_FIELDS,
} from "@vs/publisher";
import { migrate, migrations, openDatabase } from "../db.js";
import { bucketSize } from "../publishing/bucket.js";
import { type SecretName, type Secrets, systemSecrets } from "../publishing/secrets.js";
import {
  CloudConfig,
  cloudPath,
  localQueuePath,
  openStore,
  readCloud,
  tokenKey,
} from "../publishing/store.js";
import { askSecret } from "../publishing/terminal.js";

type Print = (line: string) => void;
type Tools = { secrets: Secrets; fetch: Fetch; askSecret: (question: string) => Promise<string> };
const TOOLS: Tools = { secrets: systemSecrets, fetch, askSecret };

/** `null` if the arguments are not valid. */
export function parseCloud(args: readonly string[]) {
  try {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: {
        account: { type: "string" },
        database: { type: "string" },
        worker: { type: "string" },
        bucket: { type: "string" },
      },
    });
    const action = positionals.join(" ");
    if (action === "secrets" && args.length === 1) return { action } as const;
    const config = CloudConfig.safeParse({
      ...{ account_id: values.account, database_id: values.database, worker_url: values.worker },
      bucket: values.bucket ?? null,
    });
    return action === "connect" && config.success ? ({ action, config: config.data } as const) : null;
  } catch {
    return null;
  }
}

/** What had already gone out must not go out again, so the whole queue moves, with its accounts. */
async function moveQueue(root: string, to: Sql): Promise<number> {
  const path = localQueuePath(root);
  if (!existsSync(path)) return 0;
  const db = openDatabase(path);
  let moved = 0;
  try {
    migrate(db, migrations("cloud"));
    const from = fileSql(db);
    for (const table of ["social_accounts", "publish_jobs"]) {
      for (const row of await from(`SELECT * FROM ${table}`)) {
        const columns = Object.keys(row);
        const values = columns.map((name) => `:${name}`).join(", ");
        await to(`INSERT OR IGNORE INTO ${table}(${columns.join(", ")}) VALUES (${values})`, row);
        moved++;
      }
    }
  } finally {
    db.close();
  }
  for (const end of ["", "-wal", "-shm"])
    if (existsSync(path + end)) renameSync(path + end, `${path}.moved${end}`);
  return moved;
}

/** From here on, the queue lives in D1. Nothing is written down until everything answers. */
async function connectCloud(
  config: CloudConfig,
  root: string,
  print: Print,
  { secrets, fetch, askSecret }: Tools,
): Promise<number> {
  const token = await askSecret("Cloudflare API token, limited to this database and this bucket");
  const { account_id: accountId, database_id: databaseId } = config;
  const sql = restSql(fetch, { accountId, databaseId, apiToken: token });
  await sql("SELECT count(*) AS n FROM publish_jobs");
  if (config.bucket) await bucketSize(fetch, config, token);
  const home = await fetch(config.worker_url, { redirect: "manual" });
  if (!home.ok) throw new Error(`the Worker answers ${home.status} at ${config.worker_url}`);
  await secrets.set("cloudflare-token", token);
  const moved = await moveQueue(root, sql);
  writeFileSync(cloudPath(root), JSON.stringify(config, null, 2));
  print(`Cloudflare is connected; ${moved} rows moved from this PC`);
  return 0;
}

/** Another key for the tokens of every account, in case the current one has leaked. */
export async function rotateKey(
  root: string,
  print: Print,
  { secrets, fetch }: Tools = TOOLS,
): Promise<number> {
  const store = await openStore(root, secrets, fetch);
  try {
    const old = await tokenKey(secrets);
    const oldText = await secrets.get("token-key");
    const text = newKey();
    const key = await importKey(text);
    const accounts = await store.sql("SELECT * FROM social_accounts WHERE access_token_enc IS NOT NULL");
    const changes: { next: Row; prev: Row }[] = [];
    for (const account of accounts) {
      const id = String(account.id);
      const next: Row = { id, token_version: account.token_version ?? null };
      const prev: Row = { id, token_version: Number(account.token_version) + 1 };
      for (const field of TOKEN_FIELDS) {
        const place = placeOf(id, field);
        const sealed = account[field];
        next[field] = sealed ? await encrypt(key, await decrypt(old, String(sealed), place), place) : null;
        prev[field] = sealed ?? null;
      }
      changes.push({ next, prev });
    }
    const updateSql = `UPDATE social_accounts SET access_token_enc = :access_token_enc,
      refresh_token_enc = :refresh_token_enc, prev_refresh_token_enc = :prev_refresh_token_enc,
      token_version = token_version + 1
      WHERE id = :id AND token_version = :token_version RETURNING id`;
    // Write the new key first so a crash mid-loop cannot leave rows sealed with an unsaved key; roll back on failure.
    await secrets.set("token-key", text);
    const applied: Row[] = [];
    try {
      for (const { next, prev } of changes) {
        const updated = await store.sql(updateSql, next);
        if (updated.length === 0) throw new Error(`${next.id} changed during rotation`);
        applied.push(prev);
      }
    } catch (error) {
      const stuck: string[] = [];
      for (const prev of applied.reverse()) {
        const restored = await store.sql(updateSql, prev).catch(() => []);
        if (restored.length === 0) stuck.push(String(prev.id));
      }
      if (stuck.length === 0 && oldText) await secrets.set("token-key", oldText);
      else if (stuck.length > 0)
        throw new Error(
          `${(error as Error).message}; rollback failed for ${stuck.join(", ")} (do not discard current token-key)`,
        );
      throw error;
    }
    print(`${changes.length} accounts have a new key${store.cloud ? ". Now: vs cloud secrets" : ""}`);
    return 0;
  } finally {
    store.close();
  }
}

/** Name in the Worker of each secret that it needs. */
const WORKER_SECRETS: Partial<Record<SecretName, string>> = {
  "token-key": "TOKEN_KEY",
  "tiktok-client-id": "TIKTOK_CLIENT_ID",
  "tiktok-client-secret": "TIKTOK_CLIENT_SECRET",
};

/** The Worker cannot read this PC: it gets its own copy, straight from the credential store to Wrangler. */
export async function workerSecrets(root: string, secrets: Secrets): Promise<Record<string, string>> {
  const cloud = readCloud(root);
  if (!cloud) throw new Error("connect Cloudflare first: vs cloud connect");
  await tokenKey(secrets);
  const values: Record<string, string> = { PUBLIC_URL: cloud.worker_url };
  for (const [name, inWorker] of Object.entries(WORKER_SECRETS)) {
    const value = await secrets.get(name as SecretName);
    if (value) values[inWorker] = value;
  }
  return values;
}

const WRANGLER = "npx -y wrangler@4.177.0 secret bulk --config workers/publisher/wrangler.jsonc";

async function sendSecrets(root: string, print: Print, { secrets }: Tools): Promise<number> {
  const input = JSON.stringify(await workerSecrets(root, secrets));
  // With a shell because on Windows npx is a .cmd. The command is constant and the secrets go through stdin.
  const { status } = spawnSync(WRANGLER, {
    ...{ cwd: root, input, shell: true, windowsHide: true, stdio: ["pipe", "inherit", "inherit"] },
  });
  print(status === 0 ? "the Worker has its secrets" : "Wrangler failed: is `npx wrangler login` done?");
  return status === 0 ? 0 : 1;
}

export const cloud = (
  options: NonNullable<ReturnType<typeof parseCloud>>,
  root: string,
  print: Print,
  tools: Tools = TOOLS,
): Promise<number> =>
  options.action === "connect"
    ? connectCloud(options.config, root, print, tools)
    : sendSecrets(root, print, tools);
