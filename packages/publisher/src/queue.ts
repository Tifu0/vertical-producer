import {
  assertTransition,
  backoffMs,
  CLAIM_JOB_SQL,
  idempotencyKey,
  JOB,
  MAX_ATTEMPTS,
  PublishJob,
} from "@vs/contracts";
import type { Adapter, JobStatus, Media, Step, StepContext } from "./adapters/adapter.js";
import { instagram } from "./adapters/instagram.js";
import { tiktok } from "./adapters/tiktok.js";
import { youtube } from "./adapters/youtube.js";
import { PublishError, redact } from "./errors.js";
import type { Fetch } from "./http.js";
import { type ApiPlatform, identify } from "./oauth.js";
import type { Row, Sql } from "./sql.js";
import { accessToken, type TokenStore } from "./tokens.js";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** Between approving and the first request to a platform, so that Germán can call it off. */
export const CANCEL_WINDOW_MS = 10 * MINUTE;
/** Instagram takes a while to process a video. */
const HEAD_START_MS = 20 * MINUTE;
/** The bucket deletes everything after seven days. */
const MAX_CLOUD_AHEAD_MS = 6 * DAY;
/** Later than this, the moment that was approved has passed. */
const MAX_LATE_MS = DAY;
const PENDING_DRAFTS = 5;

const ADAPTERS = { youtube, instagram, tiktok } as unknown as Record<ApiPlatform, Adapter>;

/** When a job starts, which is not when its video is seen. */
function firstStep(job: PublishJob, now: Date): Date {
  const scheduled = Date.parse(job.scheduled_at);
  const wanted = { youtube: 0, instagram: scheduled - HEAD_START_MS, tiktok: scheduled, x: scheduled };
  return new Date(Math.max(now.getTime() + CANCEL_WINDOW_MS, wanted[job.platform]));
}

/** Apart from `enqueue`, so that all the platforms can be checked before the first one is queued. */
export async function checkJob(sql: Sql, job: PublishJob, now: Date): Promise<void> {
  PublishJob.parse(job);
  const ahead = Date.parse(job.scheduled_at) - now.getTime();
  if (ahead < CANCEL_WINDOW_MS) throw new Error("schedule it at least 10 minutes from now");
  if (job.executor === "cloud" && ahead > MAX_CLOUD_AHEAD_MS)
    throw new Error("the cloud keeps a video for 7 days: schedule it at most 6 days ahead");
  const [account] = await sql("SELECT platform, status FROM social_accounts WHERE id = :id", {
    id: job.social_account_id,
  });
  if (account?.platform !== job.platform || account.status !== "active")
    throw new Error(`${job.social_account_id} is not an active ${job.platform} account`);
}

/** A second job for the same video and account is an error, whatever its time. */
export async function enqueue(sql: Sql, job: PublishJob, tags: unknown, now: Date): Promise<void> {
  await checkJob(sql, job, now);
  const rows = await sql(
    `INSERT INTO publish_jobs(id, variant_id, social_account_id, idempotency_key, executor, scheduled_at,
       payload_json, creative_tags_json, status, next_attempt_at)
     VALUES (:id, :variant, :account, :unique, :executor, :scheduled, :payload, :tags, :status, :next)
     ON CONFLICT(idempotency_key) DO NOTHING RETURNING id`,
    {
      ...{ id: job.job_id, variant: job.variant_id, account: job.social_account_id },
      ...{ unique: idempotencyKey(job), executor: job.executor, scheduled: job.scheduled_at },
      ...{ payload: JSON.stringify(job), tags: JSON.stringify(tags) },
      ...{ status: job.executor === "manual" ? "manual_pending" : "queued" },
      next: firstStep(job, now).toISOString(),
    },
  );
  if (rows.length === 0) throw new Error(`${job.variant_id} is already queued for ${job.social_account_id}`);
}

export type Runner = Omit<TokenStore, "now"> & {
  now: () => Date;
  random: () => number;
  fetch: Fetch;
  executor: "cloud" | "local";
  owner: string;
  leaseMs: number;
  mediaUrl: (job: PublishJob) => Promise<string | null>;
  media: (job: PublishJob) => Promise<Media>;
};

const iso = (ms: number) => new Date(ms).toISOString();

/** Only whoever holds the lease can write. A runner that took too long finds that the job is no longer its own. */
async function save(runner: Runner, id: string, values: Row, release = true): Promise<void> {
  const columns = Object.keys(values).map((name) => `${name} = :${name}`);
  if (release) columns.push("lease_owner = NULL", "lease_until = NULL");
  const rows = await runner.sql(
    `UPDATE publish_jobs SET ${columns.join(", ")} WHERE id = :id AND lease_owner = :owner RETURNING id`,
    { ...values, id, owner: runner.owner },
  );
  if (rows.length === 0) throw new Error(`${id}: another process has taken over`);
}

async function contextOf(runner: Runner, row: Row): Promise<StepContext> {
  const { sql, now, fetch } = runner;
  const job = PublishJob.parse(JSON.parse(String(row.payload_json)));
  const [account] = await sql("SELECT id, external_account_id FROM social_accounts WHERE id = :id", {
    id: job.social_account_id,
  });
  return {
    ...{ job, fetch, now: now(), scheduledAt: new Date(job.scheduled_at) },
    status: row.status as JobStatus,
    ref: row.remote_upload_ref === null ? null : String(row.remote_upload_ref),
    account: { id: String(account?.id), externalId: String(account?.external_account_id) },
    token: await accessToken(runner, job.social_account_id),
    mark: (ref) => save(runner, job.job_id, { remote_upload_ref: ref }, false),
    mediaUrl: () => runner.mediaUrl(job),
    media: () => runner.media(job),
  };
}

const adapterOf = (job: PublishJob) => ADAPTERS[job.platform as ApiPlatform];

/** Before the first order: that the token is of the account that was chosen, and that the platform has room. */
async function assertReady(runner: Runner, context: StepContext): Promise<void> {
  const { job, account, token, now } = context;
  const { id } = await identify(runner.fetch, job.platform as ApiPlatform, token);
  if (id !== account.externalId)
    throw new PublishError("permanent", `the token belongs to another ${job.platform} account`);
  if (job.platform !== "tiktok") return;
  const [drafts] = await runner.sql(
    `SELECT count(*) AS n FROM publish_jobs
     WHERE social_account_id = :id AND status = 'inbox_sent'
       AND COALESCE(inbox_sent_at, next_attempt_at) > :since`,
    { id: account.id, since: iso(now.getTime() - DAY) },
  );
  if (Number(drafts?.n) >= PENDING_DRAFTS)
    throw new PublishError(
      "transient",
      "there are 5 drafts waiting in TikTok: post or delete one",
      6 * 60 * MINUTE,
    );
}

async function saveStep(runner: Runner, row: Row, step: Step): Promise<void> {
  const from = String(row.status);
  if (step.status !== from) assertTransition(JOB, from, step.status);
  const at = runner.now();
  // Keep the retry count across preparing/processing/publishing so repeated requeues hit MAX_ATTEMPTS.
  const finished = step.status === "published" || step.status === "inbox_sent";
  const again = step.status === "queued";
  const attempts = finished ? 0 : again ? Number(row.attempt_count) + 1 : Number(row.attempt_count);
  if (attempts >= MAX_ATTEMPTS) {
    assertTransition(JOB, from, "failed");
    await save(runner, String(row.id), {
      ...{ status: "failed", attempt_count: MAX_ATTEMPTS, error_class: "permanent" },
      last_error: "the platform failed too many times",
      next_attempt_at: at.toISOString(),
    });
    return;
  }
  await save(runner, String(row.id), {
    ...{ status: step.status, attempt_count: attempts, error_class: null, last_error: null },
    next_attempt_at: (step.after ?? at).toISOString(),
    remote_upload_ref: step.ref === undefined ? (row.remote_upload_ref ?? null) : step.ref,
    ...(step.post && { remote_post_id: step.post.id, remote_post_url: step.post.url }),
    ...(step.status === "inbox_sent" && { inbox_sent_at: at.toISOString() }),
    ...(step.status === "published" && { published_at: (step.after ?? at).toISOString() }),
  });
}

async function saveError(runner: Runner, row: Row, error: unknown): Promise<string> {
  // What is not from a platform, such as a file that is missing, is not known to be safe to repeat for ever.
  const { kind, message, retryAfterMs } =
    error instanceof PublishError ? error : new PublishError("transient", (error as Error).message);
  const text = redact(message);
  const attempts = Number(row.attempt_count) + (kind === "auth" ? 0 : 1);
  const status =
    kind === "ambiguous"
      ? "needs_check"
      : kind === "permanent" || attempts >= MAX_ATTEMPTS
        ? "failed"
        : String(row.status);
  if (kind === "auth")
    await runner.sql(
      "UPDATE social_accounts SET status = 'needs_reauth' WHERE id = :id AND status = 'active'",
      {
        id: row.social_account_id ?? null,
      },
    );
  const wait = Math.max(retryAfterMs, backoffMs(Math.max(attempts, 1), runner.random()));
  await save(runner, String(row.id), {
    ...{ status, attempt_count: attempts, error_class: kind, last_error: text },
    next_attempt_at: iso(runner.now().getTime() + wait),
    // The platform answered no: what was marked before sending did not happen.
    ...(kind !== "ambiguous" && { remote_upload_ref: row.remote_upload_ref ?? null }),
  });
  return `${status} (${kind}: ${text})`;
}

export type Outcome = { id: string; platform: string; result: string };

/** Advances one job by one step. `null` if there is nothing to do now. */
export async function runOne(runner: Runner): Promise<Outcome | null> {
  const { sql, now, executor, owner, leaseMs } = runner;
  const [row] = await sql(CLAIM_JOB_SQL, {
    ...{ owner, executor, now: now().toISOString(), lease_until: iso(now().getTime() + leaseMs) },
  });
  if (!row) return null;
  const { platform } = JSON.parse(String(row.payload_json)) as { platform: string };
  const done = (result: string): Outcome => ({ id: String(row.id), platform, result });
  try {
    if (row.status === "queued") {
      if (now().getTime() - Date.parse(String(row.scheduled_at)) > MAX_LATE_MS)
        throw new PublishError("permanent", "its time passed more than a day ago: schedule it again");
      // Written down before anything leaves, so that a crash is seen as half done and not as never started.
      assertTransition(JOB, "queued", "preparing");
      await save(runner, String(row.id), { status: "preparing" }, false);
      row.status = "preparing";
    }
    const context = await contextOf(runner, row);
    // Re-check account identity whenever starting a fresh upload/container, even after a retry in processing.
    if (context.status === "preparing" || context.ref === null) await assertReady(runner, context);
    const step = await adapterOf(context.job).step(context);
    await saveStep(runner, row, step);
    return done(step.status);
  } catch (error) {
    return done(await saveError(runner, row, error));
  }
}

async function jobRow(sql: Sql, id: string): Promise<Row> {
  const [row] = await sql("SELECT * FROM publish_jobs WHERE id = :id", { id });
  if (!row) throw new Error(`unknown job: ${id}`);
  return row;
}

/** Changes a job by hand, if it is still as it was read and nobody is working on it. */
async function change(sql: Sql, row: Row, values: Row, now: Date): Promise<void> {
  assertTransition(JOB, String(row.status), String(values.status));
  const columns = Object.keys(values).map((name) => `${name} = :${name}`);
  const rows = await sql(
    `UPDATE publish_jobs SET ${columns.join(", ")} WHERE id = :id AND status = :before
       AND (lease_until IS NULL OR lease_until < :now) RETURNING id`,
    { ...values, id: row.id ?? null, before: row.status ?? null, now: now.toISOString() },
  );
  if (rows.length === 0)
    throw new Error(`${row.id} is being published right now: look at it again in a while`);
}

/** Instagram publishes last, so it can be stopped until the end. The others already have the video by then. */
export async function cancel(sql: Sql, id: string, now: Date): Promise<void> {
  const row = await jobRow(sql, id);
  const { platform } = JSON.parse(String(row.payload_json)) as PublishJob;
  if (row.status === "processing" && platform !== "instagram")
    throw new Error(`too late: ${platform} already has the video. Delete it there`);
  // The key is freed, so that the same video can be scheduled again.
  const idempotency_key = `${row.idempotency_key}:cancelled:${id}`;
  await change(sql, row, { status: "cancelled", idempotency_key }, now);
}

/** Germán has posted it himself, or has seen that it is there. */
export async function markDone(sql: Sql, id: string, url: string | null, now: Date): Promise<void> {
  const published_at = now.toISOString();
  // Without a link, the platform's id stays as it was.
  const link: Row = url
    ? { remote_post_id: url.split(/[?#]/)[0]?.split("/").filter(Boolean).at(-1) ?? url }
    : {};
  await change(
    ...([sql, await jobRow(sql, id)] as const),
    { status: "published", published_at, ...link, ...(url && { remote_post_url: url }) },
    now,
  );
}

/** Only Germán can say that an unconfirmed order did not get there. */
export async function retry(sql: Sql, id: string, now: Date): Promise<void> {
  const values = { attempt_count: 0, remote_upload_ref: null, next_attempt_at: now.toISOString() };
  await change(sql, await jobRow(sql, id), { status: "queued", ...values }, now);
}

/** Asks the platforms about the orders whose answer was lost. */
export async function resolveLost(runner: Runner): Promise<Outcome[]> {
  const { sql, now, executor, owner, leaseMs } = runner;
  const lost = await sql(
    `UPDATE publish_jobs SET lease_owner = :owner, lease_until = :until
     WHERE status = 'needs_check' AND executor = :executor
       AND (lease_until IS NULL OR lease_until < :now) RETURNING *`,
    { owner, executor, now: now().toISOString(), until: iso(now().getTime() + leaseMs) },
  );
  const outcomes: Outcome[] = [];
  for (const row of lost) {
    const id = String(row.id);
    let result = "needs_check: look for it on the platform and use `vs publish done` or `vs publish retry`";
    let platform = "";
    try {
      const context = await contextOf(runner, row);
      platform = context.job.platform;
      const step = await adapterOf(context.job).check(context);
      if (step) {
        await saveStep(runner, row, step);
        outcomes.push({ id, platform, result: step.status });
        continue;
      }
    } catch (error) {
      result = `needs_check: ${redact((error as Error).message)}`;
    }
    await save(runner, id, {});
    outcomes.push({ id, platform, result });
  }
  return outcomes;
}
