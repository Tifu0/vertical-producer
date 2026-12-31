import { bearer, type Fetch, type Json } from "@vs/publisher";
import type { CloudConfig } from "./store.js";

/** Half of the free tier: beyond it, Cloudflare charges the card. */
const MAX_BYTES = 5 * 1024 ** 3;

async function call(fetch: Fetch, url: string, init: RequestInit): Promise<Json> {
  const response = await fetch(url, init);
  const body = (await response.json()) as Json;
  if (body.success) return body;
  const errors = (body.errors ?? []) as { message: string }[];
  throw new Error(`R2: ${errors.map((e) => e.message).join("; ") || response.status}`);
}

const objectsUrl = ({ account_id, bucket }: CloudConfig) =>
  `https://api.cloudflare.com/client/v4/accounts/${account_id}/r2/buckets/${bucket}/objects`;

export async function bucketSize(fetch: Fetch, cloud: CloudConfig, apiToken: string): Promise<number> {
  let [total, cursor] = [0, ""];
  do {
    const query = new URLSearchParams({ per_page: "1000", ...(cursor && { cursor }) });
    const page = await call(fetch, `${objectsUrl(cloud)}?${query}`, { headers: bearer(apiToken) });
    total += (page.result as { size: number }[]).reduce((sum, { size }) => sum + size, 0);
    const next = (page.result_info ?? {}) as { cursor?: string; is_truncated?: boolean };
    cursor = next.is_truncated ? (next.cursor ?? "") : "";
  } while (cursor);
  return total;
}

/** Uploads a video, unless the bucket would go over the limit that keeps it free. */
export async function uploadVideo(
  fetch: Fetch,
  cloud: CloudConfig,
  apiToken: string,
  key: string,
  data: Uint8Array<ArrayBuffer>,
): Promise<void> {
  const used = await bucketSize(fetch, cloud, apiToken);
  if (used + data.length > MAX_BYTES)
    throw new Error("the bucket would go over 5 GB: wait for it to be cleaned");
  await call(fetch, `${objectsUrl(cloud)}/${key}`, {
    method: "PUT",
    headers: { ...bearer(apiToken), "content-type": "video/mp4" },
    body: data,
  });
}

export async function deleteVideo(
  fetch: Fetch,
  cloud: CloudConfig,
  apiToken: string,
  key: string,
): Promise<void> {
  await call(fetch, `${objectsUrl(cloud)}/${key}`, {
    method: "DELETE",
    headers: bearer(apiToken),
  });
}
