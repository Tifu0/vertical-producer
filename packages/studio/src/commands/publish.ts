import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { CampaignBrief, idempotencyKey, type Platform, PublishJob } from "@vs/contracts";
import {
  cancel,
  checkJob,
  enqueue,
  type Fetch,
  markDone,
  type Row,
  resolveLost,
  retry,
  runOne,
} from "@vs/publisher";
import type { z } from "zod";
import { withDatabase } from "../db.js";
import { safePath } from "../paths.js";
import { accountsOf } from "../publishing/accounts.js";
import { deleteVideo, uploadVideo } from "../publishing/bucket.js";
import { creativeTags, planJobs } from "../publishing/jobs.js";
import { localRunner, videoOf } from "../publishing/runner.js";
import { type Secrets, systemSecrets } from "../publishing/secrets.js";
import { openStore, type Store } from "../publishing/store.js";
import { variantById } from "../review/variants.js";
import { openInBrowser } from "./accounts.js";

type Print = (line: string) => void;
type Platforms = z.infer<typeof Platform>[];
export type Tools = {
  secrets: Secrets;
  fetch: Fetch;
  now: () => Date;
  sleep: (ms: number) => Promise<unknown>;
  open: (url: string) => void;
};
const TOOLS: Tools = {
  ...{ secrets: systemSecrets, fetch, now: () => new Date(), sleep, open: openInBrowser },
};

const PENDING = "('queued','preparing','processing','publishing')";
/** `vs publish run` stays for steps that come soon, such as Instagram processing a video. */
const STAY_MS = 10 * 60_000;

const local = (date: unknown) =>
  new Date(String(date)).toLocaleString("sv-SE", { dateStyle: "short", timeStyle: "short" });

type Queue = { variant: string; at: string; dryRun: boolean };

/** Everything is checked before the first job is written: half of the platforms is worse than none. */
async function queue(
  root: string,
  store: Store,
  { variant: id, at, dryRun }: Queue,
  tools: Tools,
  print: Print,
) {
  const variant = withDatabase(root, (db) => variantById(db, id));
  if (variant.status !== "winner")
    throw new Error(`${id} is ${variant.status}: only an approved variant goes out`);
  const time = new Date(at);
  if (Number.isNaN(time.getTime())) throw new Error(`${at} is not a date: use 2027-01-31T18:00`);
  const file = safePath(root, `workspace/batches/${variant.batchId}/brief.json`);
  const brief = CampaignBrief.parse(JSON.parse(readFileSync(file, "utf8")));
  const accounts = await accountsOf(store.sql, {
    profile: brief.profile_id,
    locale: variant.manifest.locale,
  });
  const platforms: Platforms = brief.target_platforms;
  const { jobs: all, missing } = planJobs({
    root,
    variant,
    platforms,
    accounts,
    at: time,
    cloud: store.cloud,
  });
  for (const platform of missing)
    print(`${platform}: there is no active ${variant.manifest.locale} account for ${brief.profile_id}`);
  // If a previous attempt stopped halfway, this one only adds what is missing.
  const queued = await store.sql("SELECT idempotency_key FROM publish_jobs WHERE variant_id = :id", { id });
  const known = new Set(queued.map((row) => row.idempotency_key));
  const jobs = all.filter((job) => !known.has(idempotencyKey(job)));
  for (const { platform } of all.filter((job) => !jobs.includes(job)))
    print(`${platform}: it was already queued; cancel it to change its time`);
  if (jobs.length === 0) return 1;
  for (const job of jobs) await checkJob(store.sql, job, tools.now());
  // The file on disk is the one that was approved.
  const [first] = jobs;
  if (first) videoOf(root, first);
  if (dryRun) {
    for (const job of jobs) print(JSON.stringify(job, null, 2));
    print("nothing has been queued");
    return 0;
  }
  const uploaded = new Set<string>();
  const committed = new Set<string>();
  const cloudToken =
    store.cloud && jobs.some((job) => job.executor === "cloud")
      ? ((await tools.secrets.get("cloudflare-token")) ?? "")
      : "";
  for (const job of jobs) {
    const key = job.executor === "cloud" && store.cloud && "r2_key" in job ? job.r2_key : null;
    if (key && store.cloud && !uploaded.has(key)) {
      const data = new Uint8Array(readFileSync(videoOf(root, job)));
      await uploadVideo(tools.fetch, store.cloud, cloudToken, key, data);
      uploaded.add(key);
    }
    try {
      await enqueue(store.sql, job, creativeTags(variant), tools.now());
      if (key) committed.add(key);
    } catch (error) {
      if (key && store.cloud && uploaded.has(key) && !committed.has(key))
        await deleteVideo(tools.fetch, store.cloud, cloudToken, key).catch(() => {});
      throw error;
    }
    print(`${job.job_id}  ${job.platform}  ${local(job.scheduled_at)}  ${job.executor}`);
  }
  print("There are 10 minutes to call it off: vs publish cancel <job>");
  if (jobs.some((job) => job.executor === "local")) print("Now vs publish run, with this PC on");
  return 0;
}

async function list({ sql }: Store, print: Print): Promise<number> {
  const rows = await sql(
    `SELECT j.id, a.platform, a.handle, j.variant_id, j.executor, j.status, j.scheduled_at, j.remote_post_url,
       j.last_error
     FROM publish_jobs j JOIN social_accounts a ON a.id = j.social_account_id ORDER BY j.scheduled_at DESC LIMIT 50`,
  );
  for (const r of rows)
    print(
      [r.id, r.status, r.platform, r.handle, r.variant_id, local(r.scheduled_at), r.executor]
        .concat(r.remote_post_url ?? [], r.last_error ?? [])
        .join("  "),
    );
  if (rows.length === 0) print("there is nothing in the queue");
  return 0;
}

type Run = { takeOver: boolean; wait: boolean; dryRun: boolean };

/**
 * Publishes what is due. With `takeOver`, also what the cloud had, once nobody holds it. With `wait`, it stays until
 * the queue of this PC is empty.
 */
async function runQueue(
  root: string,
  store: Store,
  { takeOver, wait, dryRun }: Run,
  tools: Tools,
  print: Print,
) {
  const { sql } = store;
  const now = () => tools.now().toISOString();
  if (dryRun) {
    const due = await sql(
      `SELECT payload_json, status FROM publish_jobs
       WHERE status IN ${PENDING} AND (executor = 'local' OR executor = :also) AND next_attempt_at <= :now`,
      { also: takeOver ? "cloud" : "local", now: now() },
    );
    for (const row of due) print(`${row.status} ${row.payload_json}`);
    print(`${due.length} jobs would advance; nothing has been sent`);
    return 0;
  }
  if (takeOver)
    await sql(
      `UPDATE publish_jobs SET executor = 'local' WHERE executor = 'cloud' AND status IN ${PENDING}
         AND (lease_until IS NULL OR lease_until < :now)`,
      { now: now() },
    );
  const { runner, close } = await localRunner(root, store, tools);
  let ok = true;
  const show = ({ id, platform, result }: { id: string; platform: string; result: string }) => {
    if (/^(failed|needs_check)/.test(result)) ok = false;
    print(`${id}  ${platform}  ${result}`);
  };
  try {
    for (const outcome of await resolveLost(runner)) show(outcome);
    for (;;) {
      const outcome = await runOne(runner);
      if (outcome) {
        show(outcome);
        continue;
      }
      const [next] = await sql(
        `SELECT min(max(next_attempt_at, coalesce(lease_until, ''))) AS at FROM publish_jobs
         WHERE executor = 'local' AND status IN ${PENDING}
           AND social_account_id IN (SELECT id FROM social_accounts WHERE status = 'active')`,
      );
      if (!next?.at) return ok ? 0 : 1;
      const left = Date.parse(String(next.at)) - tools.now().getTime();
      if (!wait && left > STAY_MS) {
        print(`Next: ${local(next.at)}. Run it again then, or leave it open with --wait`);
        return ok ? 0 : 1;
      }
      // Never one long sleep: a laptop that is suspended would wake up late.
      await tools.sleep(Math.min(Math.max(left, 1000), 60_000));
    }
  } finally {
    close();
  }
}

const UPLOAD_PAGE = {
  instagram: "https://www.instagram.com/",
  tiktok: "https://www.tiktok.com/tiktokstudio/upload",
  youtube: "https://studio.youtube.com/",
};

/** Everything needed to post by hand, or for the agent to do it in Germán's browser. */
async function kit(root: string, { sql }: Store, id: string, tools: Tools, print: Print): Promise<number> {
  const [row] = await sql("SELECT payload_json, status FROM publish_jobs WHERE id = :id", { id });
  if (!row) throw new Error(`unknown job: ${id}`);
  if (!["manual_pending", "inbox_sent"].includes(String(row.status)))
    throw new Error(`${id} is ${row.status}: there is nothing to do by hand`);
  const job = PublishJob.parse(JSON.parse(String(row.payload_json)));
  const file = videoOf(root, job);
  const text =
    job.platform === "x"
      ? job.text
      : job.platform === "tiktok"
        ? job.suggested_caption
        : job.platform === "instagram"
          ? job.caption
          : job.title;
  const page =
    job.platform === "x"
      ? `https://x.com/intent/post?text=${encodeURIComponent(text)}`
      : UPLOAD_PAGE[job.platform];
  print(`Vídeo: ${file}`);
  print(`Texto: ${text}`);
  print(`Hora: ${local(job.scheduled_at)}`);
  print(`Etiqueta de IA: ${job.ai_label ? "SÍ, márcala antes de publicar" : "no hace falta"}`);
  print("Música: ya va en el vídeo. No añadas ningún sonido de la plataforma");
  if (row.status === "inbox_sent") print("El borrador está en los avisos de TikTok, en tu móvil");
  else {
    if (process.platform === "win32")
      spawn("explorer.exe", ["/select,", file], { detached: true, stdio: "ignore" }).unref();
    tools.open(page);
  }
  print(`Al terminar: vs publish done ${id} --url <enlace>`);
  return 0;
}

const ACTIONS = ["queue", "list", "run", "kit", "cancel", "done", "retry", "pause", "resume"] as const;

/** `null` if the arguments are not valid. */
export function parsePublish(args: readonly string[]) {
  try {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: {
        at: { type: "string" },
        url: { type: "string" },
        "dry-run": { type: "boolean", default: false },
        local: { type: "boolean", default: false },
        wait: { type: "boolean", default: false },
        all: { type: "boolean", default: false },
      },
    });
    const [name, target, ...rest] = positionals;
    const action = ACTIONS.find((one) => one === name);
    const needsTarget = ["queue", "kit", "cancel", "done", "retry"].includes(name ?? "");
    if (!action || rest.length > 0 || needsTarget !== Boolean(target)) return null;
    if ((action === "queue") !== Boolean(values.at) || (values.url && action !== "done")) return null;
    if (action === "pause" && !values.all) return null;
    const { at = "", url = null, local: takeOver, wait, "dry-run": dryRun } = values;
    return { action, target: target ?? "", at, url, takeOver, wait, dryRun };
  } catch {
    return null;
  }
}

export async function publish(
  options: NonNullable<ReturnType<typeof parsePublish>>,
  root: string,
  print: Print,
  tools: Tools = TOOLS,
): Promise<number> {
  const { action, target, url, dryRun } = options;
  const store = await openStore(root, tools.secrets, tools.fetch);
  const { sql } = store;
  try {
    if (action === "queue") return await queue(root, store, { ...options, variant: target }, tools, print);
    if (action === "list") return await list(store, print);
    if (action === "run") return await runQueue(root, store, options, tools, print);
    if (action === "kit") return await kit(root, store, target, tools, print);
    if (dryRun) {
      print(`${action} ${target}: nothing has been changed`);
      return 0;
    }
    if (action === "cancel") await cancel(sql, target, tools.now());
    if (action === "done") await markDone(sql, target, url, tools.now());
    if (action === "retry") await retry(sql, target, tools.now());
    if (action === "pause" || action === "resume") {
      const [from, to] = action === "pause" ? ["active", "paused"] : ["paused", "active"];
      const changed: Row[] = await sql(
        "UPDATE social_accounts SET status = :to WHERE status = :from RETURNING handle",
        { from, to },
      );
      print(`${to}: ${changed.map((r) => r.handle).join(", ") || "none"}`);
      return 0;
    }
    print(`${target}: ${action}`);
    return 0;
  } finally {
    store.close();
  }
}
