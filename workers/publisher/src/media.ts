/** What is used of the binding of a bucket. */
export type Bucket = {
  head: (key: string) => Promise<{ size: number; httpEtag: string } | null>;
  get: (
    key: string,
    options: { range: { offset: number; length: number } },
  ) => Promise<{ body: ReadableStream<Uint8Array> } | null>;
  delete: (keys: string[]) => Promise<void>;
};

const KEY = /^\/(m\/[a-f0-9]{32}\.mp4)$/;

/** `null` if it cannot be satisfied. Several ranges at once, or another unit, are answered with the whole file. */
function rangeOf(header: string | null, size: number): { from: number; to: number; partial: boolean } | null {
  const whole = { from: 0, to: size - 1, partial: false };
  const [, first, last] = header?.match(/^bytes=(\d*)-(\d*)$/) ?? [];
  if (!first && !last) return whole;
  // "-500" are the last 500 bytes.
  const from = first ? Number(first) : Math.max(0, size - Number(last));
  const to = first && last ? Math.min(Number(last), size - 1) : size - 1;
  if (from > to) return null;
  return { from, to, partial: true };
}

/** A video, whole or in part. Never a redirect: TikTok would reject it. `null` if the path is not of a video. */
export async function serveMedia(request: Request, bucket: Bucket): Promise<Response | null> {
  const key = new URL(request.url).pathname.match(KEY)?.[1];
  if (!key) return null;
  const file = await bucket.head(key);
  if (!file) return new Response("not found", { status: 404 });
  const range = rangeOf(request.headers.get("range"), file.size);
  if (!range)
    return new Response(null, { status: 416, headers: { "content-range": `bytes */${file.size}` } });
  const { from, to, partial } = range;
  const length = to - from + 1;
  const headers = new Headers({
    ...{ "content-type": "video/mp4", "accept-ranges": "bytes", "content-length": String(length) },
    ...{ etag: file.httpEtag, "x-robots-tag": "noindex", "cache-control": "private, max-age=3600" },
    ...(partial && { "content-range": `bytes ${from}-${to}/${file.size}` }),
  });
  const status = partial ? 206 : 200;
  if (request.method === "HEAD") return new Response(null, { status, headers });
  const object = await bucket.get(key, { range: { offset: from, length } });
  return object ? new Response(object.body, { status, headers }) : new Response("not found", { status: 404 });
}
