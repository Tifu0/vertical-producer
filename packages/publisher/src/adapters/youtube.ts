import type { PublishJob } from "@vs/contracts";
import { PublishError, redact } from "../errors.js";
import { bearer, type Json, jsonBody, send } from "../http.js";
import type { Adapter, Step, StepContext } from "./adapter.js";

type Job = Extract<PublishJob, { platform: "youtube" }>;
type Context = StepContext<Job>;

const UPLOAD = "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status";
/** Google only schedules in the future, and a late upload must not go out as private for ever. */
const SOON_MS = 60_000;

function videoOf({ job, scheduledAt, now }: Context) {
  const onTime = scheduledAt.getTime() - now.getTime() > SOON_MS;
  return {
    snippet: { title: job.title, description: job.description },
    status: {
      ...(onTime
        ? { privacyStatus: "private", publishAt: scheduledAt.toISOString() }
        : { privacyStatus: "public" }),
      selfDeclaredMadeForKids: job.made_for_kids,
      containsSyntheticMedia: job.ai_label,
    },
  };
}

async function failure(response: Response): Promise<PublishError> {
  const text = await response.text();
  if (response.status === 401) return new PublishError("auth", "YouTube no longer accepts the token");
  // The quota comes back at midnight in California: trying every few minutes would only use up the attempts.
  if (/quotaExceeded|uploadLimitExceeded|rateLimitExceeded/.test(text))
    return new PublishError("transient", "the daily YouTube quota is used up", 6 * 3_600_000);
  return new PublishError("permanent", `${response.status}: ${redact(text)}`);
}

async function openSession(context: Context): Promise<Step> {
  const { fetch, token, job } = context;
  const { headers, ...request } = jsonBody(token, videoOf(context));
  const response = await send(fetch, UPLOAD, {
    ...request,
    headers: {
      ...(headers as Record<string, string>),
      "x-upload-content-length": String(job.media.bytes),
      "x-upload-content-type": "video/mp4",
    },
  });
  const session = response.headers.get("location");
  if (!response.ok || !session) throw await failure(response);
  return { status: "processing", ref: session };
}

const finished = async (response: Response, { scheduledAt, now }: Context): Promise<Step> => {
  const { id } = (await response.json()) as Json;
  if (typeof id !== "string")
    throw new PublishError("ambiguous", "YouTube finished without saying which video");
  const at = scheduledAt.getTime() > now.getTime() ? scheduledAt : now;
  return { status: "published", after: at, post: { id, url: `https://youtube.com/shorts/${id}` } };
};

/** What the session has received so far, or the video if it had already finished. */
async function resume(context: Context): Promise<{ from: number } | Step | null> {
  const { fetch, token, ref, job } = context;
  const response = await send(fetch, ref ?? "", {
    method: "PUT",
    headers: { ...bearer(token), "content-range": `bytes */${job.media.bytes}` },
  });
  if (response.status === 308) {
    const last = response.headers.get("range")?.match(/-(\d+)$/)?.[1];
    return { from: last ? Number(last) + 1 : 0 };
  }
  if (response.ok) return finished(response, context);
  // An expired session does not say whether the video had already arrived.
  if (response.status === 404 || response.status === 410) return null;
  throw await failure(response);
}

async function upload(context: Context): Promise<Step> {
  const state = await resume(context);
  if (state === null) throw new PublishError("ambiguous", "the upload expired: check in YouTube Studio");
  if ("status" in state) return state;
  const { fetch, token, ref } = context;
  const { size, read } = await context.media();
  const response = await send(
    fetch,
    ref ?? "",
    {
      method: "PUT",
      headers: {
        ...bearer(token),
        "content-type": "video/mp4",
        "content-range": `bytes ${state.from}-${size - 1}/${size}`,
      },
      body: await read(state.from, size),
    },
    // Not ambiguous: the next step asks the session what arrived.
    "transient",
    30 * 60_000,
  );
  if (response.status === 308) throw new PublishError("transient", "the upload was cut off");
  if (!response.ok) throw await failure(response);
  return finished(response, context);
}

/** It is uploaded at once, as private, and Google makes it public at its time with the PC off. */
export const youtube: Adapter<Job> = {
  step: (context) => (context.ref ? upload(context) : openSession(context)),
  check: async (context) => {
    if (!context.ref) return null;
    const state = await resume(context);
    return state && "status" in state ? state : null;
  },
};
