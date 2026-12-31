import type { PublishJob } from "@vs/contracts";
import { PublishError } from "../errors.js";
import { bearer, type Json, jsonBody, sendJson } from "../http.js";
import { expired } from "../oauth.js";
import { type Adapter, later, type Step, type StepContext } from "./adapter.js";

type Job = Extract<PublishJob, { platform: "instagram" }>;
type Context = StepContext<Job>;

const API = "https://graph.instagram.com";
/** The documentation says 50 in one place and 100 in another. */
const DAILY_POSTS = 50;

const get = ({ fetch, token }: Context, path: string) =>
  sendJson(fetch, `${API}/${path}`, { headers: bearer(token) }, "transient", expired);

async function createContainer(context: Context): Promise<Step> {
  const { fetch, token, job, account, now } = context;
  const { data } = (await get(context, `${account.externalId}/content_publishing_limit`)) as {
    data?: Json[];
  };
  if (Number(data?.[0]?.quota_usage) >= DAILY_POSTS)
    throw new PublishError("transient", "Instagram takes no more posts today", 3_600_000);
  const url = await context.mediaUrl();
  if (!url) throw new PublishError("permanent", "Instagram needs a public address for the video");
  const body = {
    ...{ media_type: "REELS", video_url: url, caption: job.caption, share_to_feed: job.share_to_feed },
    is_ai_generated: job.ai_label,
  };
  // A container that is not published does nothing and expires by itself: it can be repeated.
  const path = `${API}/${account.externalId}/media`;
  const { id } = await sendJson(fetch, path, jsonBody(token, body), "transient", expired);
  return { status: "processing", ref: String(id), after: later(now, 60) };
}

/** The post of a container that is already public. The container does not say which one it is. */
async function findPost(context: Context): Promise<Step> {
  const path = `${context.account.externalId}/media?fields=id,caption,permalink&limit=10`;
  const { data } = (await get(context, path)) as { data?: Json[] };
  const post = data?.find((one) => String(one.caption ?? "") === context.job.caption);
  if (!post)
    throw new PublishError("ambiguous", "Instagram says it is published but it is not in the profile");
  return { status: "published", post: { id: String(post.id), url: String(post.permalink) } };
}

async function publish(context: Context): Promise<Step> {
  const { fetch, token, ref, account } = context;
  const path = `${API}/${account.externalId}/media_publish`;
  const { id } = await sendJson(fetch, path, jsonBody(token, { creation_id: ref }), "ambiguous", expired);
  const url = await get(context, `${id}?fields=permalink`).then(
    ({ permalink }) => String(permalink),
    // It is published: not knowing its address is no reason to fail.
    () => null,
  );
  return { status: "published", post: { id: String(id), url } };
}

/** Asks for the container before each step. That is why a process that died while publishing does not repeat it. */
async function advance(context: Context): Promise<Step> {
  const { ref, status, now, scheduledAt } = context;
  const { status_code } = await get(context, `${ref}?fields=status_code`);
  if (status_code === "PUBLISHED") return findPost(context);
  if (status_code === "EXPIRED")
    return { status: status === "publishing" ? "processing" : "queued", ref: null };
  if (status_code === "ERROR") throw new PublishError("permanent", "Instagram rejected the video");
  if (status_code !== "FINISHED") return { status, after: later(now, 60) };
  if (now < scheduledAt) return { status, after: scheduledAt };
  return status === "publishing" ? publish(context) : { status: "publishing" };
}

export const instagram: Adapter<Job> = {
  step: (context) => (context.ref ? advance(context) : createContainer(context)),
  check: async (context) => {
    if (!context.ref) return null;
    const { status_code } = await get(context, `${context.ref}?fields=status_code`);
    if (status_code === "PUBLISHED") return findPost(context);
    // Not published, and now it is certain: it goes back to the queue with a new container.
    return status_code === "FINISHED" || status_code === "EXPIRED" ? { status: "queued", ref: null } : null;
  },
};
