import type { PublishJob } from "@vs/contracts";
import { PublishError } from "../errors.js";
import { type Json, jsonBody, send, sendJson } from "../http.js";
import { type Adapter, later, type Step, type StepContext } from "./adapter.js";

type Job = Extract<PublishJob, { platform: "tiktok" }>;
type Context = StepContext<Job>;

const API = "https://open.tiktokapis.com/v2/post/publish";
/** An order without a `publish_id` yet. If the process dies here, nobody knows whether the draft exists. */
const SENDING = "sending";
const MB = 1024 * 1024;
/** Between the 5 and 64 MB that TikTok takes. The last piece carries what is left. */
const CHUNK = 32 * MB;

function explain(body: Json): PublishError | null {
  const { code, message } = (body.error ?? {}) as { code?: string; message?: string };
  if (!code || code === "ok") return null;
  const text = `TikTok: ${code}${message ? ` (${message})` : ""}`;
  if (code === "access_token_invalid" || code === "scope_not_authorized")
    return new PublishError("auth", text);
  // It counts drafts of the last 24 h: they free up when Germán posts them or deletes them.
  if (code === "spam_risk_too_many_pending_share") return new PublishError("transient", text, 6 * 3_600_000);
  if (code === "rate_limit_exceeded") return new PublishError("transient", text, 60_000);
  return new PublishError(code === "internal_error" ? "transient" : "permanent", text);
}

const pieces = (size: number) => {
  const count = Math.max(1, Math.floor(size / CHUNK));
  return { chunk: count === 1 ? size : CHUNK, count };
};

async function sendFile({ fetch, media }: Context, uploadUrl: string): Promise<void> {
  const { size, read } = await media();
  const { chunk, count } = pieces(size);
  for (let i = 0; i < count; i++) {
    const [from, to] = [i * chunk, i === count - 1 ? size : (i + 1) * chunk];
    const headers = { "content-type": "video/mp4", "content-range": `bytes ${from}-${to - 1}/${size}` };
    const request = { method: "PUT", headers, body: await read(from, to) };
    const response = await send(fetch, uploadUrl, request, "transient", 10 * 60_000);
    if (!response.ok)
      throw new PublishError("transient", `TikTok did not take the file (${response.status})`);
  }
}

async function start(context: Context): Promise<Step> {
  const { fetch, token, job, now, ref } = context;
  if (ref === SENDING) throw new PublishError("ambiguous", "the draft may already be in TikTok");
  const url = await context.mediaUrl();
  const { chunk, count } = pieces(job.media.bytes);
  const source = url
    ? { source: "PULL_FROM_URL", video_url: url }
    : {
        ...{ source: "FILE_UPLOAD", video_size: job.media.bytes, chunk_size: chunk },
        total_chunk_count: count,
      };
  await context.mark(SENDING);
  const request = jsonBody(token, { source_info: source });
  const { data } = await sendJson(fetch, `${API}/inbox/video/init/`, request, "ambiguous", explain);
  const { publish_id, upload_url } = data as { publish_id: string; upload_url?: string };
  // A draft whose file does not arrive never appears, so a failure here can be repeated.
  if (!url) await sendFile(context, String(upload_url));
  return { status: "processing", ref: publish_id, after: later(now, 30) };
}

async function follow({ fetch, token, ref, now, status }: Context): Promise<Step> {
  const request = jsonBody(token, { publish_id: ref });
  const answer = await sendJson(fetch, `${API}/status/fetch/`, request, "transient", explain);
  const data = answer.data as {
    status: string;
    fail_reason?: string;
    publicaly_available_post_id?: unknown[];
  };
  if (data.status === "SEND_TO_USER_INBOX") return { status: "inbox_sent" };
  if (data.status === "PUBLISH_COMPLETE") {
    const id = String(data.publicaly_available_post_id?.[0] ?? ref);
    return { status: "published", post: { id, url: null } };
  }
  if (data.status !== "FAILED") return { status, after: later(now, 60) };
  // TikTok could not fetch the video, or failed by itself: there is no draft, so it starts again.
  if (data.fail_reason === "internal" || data.fail_reason === "video_pull_failed")
    return { status: "queued", ref: null, after: later(now, 600) };
  throw new PublishError("permanent", `TikTok: ${data.fail_reason}`);
}

/** It leaves a draft in the inbox of the app, and Germán posts it from his phone. */
export const tiktok: Adapter<Job> = {
  step: (context) => (context.status === "preparing" ? start(context) : follow(context)),
  check: async (context) => {
    if (!context.ref || context.ref === SENDING) return null;
    const step = await follow({ ...context, status: "processing" });
    return step.status === "processing" ? null : step;
  },
};
