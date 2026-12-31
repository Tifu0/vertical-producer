import type { Fetch, Json } from "../src/index.js";

export const VIDEO = new Uint8Array(1000).fill(7);
const json = (body: unknown, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers });

/** The three platforms, with the memory that matters: how many times each video has gone out. */
export function fakePlatforms(now: () => Date) {
  const state = {
    requests: [] as { url: string; method: string; body: string }[],
    youtube: [] as Json[],
    instagram: [] as string[],
    tiktok: 0,
    container: "",
    received: 0,
    owner: "ext_1",
    /** The next answers, instead of the normal ones, for the addresses that contain the text. */
    override: [] as [string, () => Response][],
  };
  let session: Json | null = null;
  const answer = (url: string, init: RequestInit): Response => {
    const headers = new Headers(init.headers);
    const body = typeof init.body === "string" ? (JSON.parse(init.body) as Json) : {};
    if (url.includes("channels?")) return json({ items: [{ id: state.owner, snippet: { title: "c" } }] });
    if (url.includes("/me?")) return json({ data: [{ user_id: state.owner, username: "u" }] });
    if (url.includes("user/info"))
      return json({ data: { user: { open_id: state.owner, display_name: "d" } } });

    if (url.includes("uploadType=resumable")) {
      session = body;
      state.received = 0;
      return json({}, 200, { location: "https://upload.example/s?upload_id=secret" });
    }
    if (url.startsWith("https://upload.example")) {
      const range = headers.get("content-range") ?? "";
      if (!range.startsWith("bytes */")) {
        const [, from, to] = range.match(/bytes (\d+)-(\d+)/) ?? [];
        if (Number(from) !== state.received) return json({}, 400);
        state.received = Number(to) + 1;
        if (state.received === VIDEO.length) state.youtube.push(session ?? {});
      }
      if (state.received === VIDEO.length) return json({ id: "yt_1" });
      const range308 = new Headers();
      if (state.received) range308.set("range", `bytes=0-${state.received - 1}`);
      return new Response(null, { status: 308, headers: range308 });
    }

    if (url.includes("content_publishing_limit")) return json({ data: [{ quota_usage: 1 }] });
    if (url.endsWith("/media")) {
      state.container = `c_${state.requests.length}`;
      return json({ id: state.container });
    }
    if (url.includes("status_code"))
      return json({ status_code: state.instagram.includes(state.container) ? "PUBLISHED" : "FINISHED" });
    if (url.endsWith("/media_publish")) {
      state.instagram.push(String(body.creation_id));
      return json({ id: "ig_1" });
    }
    if (url.includes("permalink")) {
      const post = { id: "ig_1", caption: "hola", permalink: "https://instagram.com/reel/x" };
      return json(url.includes("/media?") ? { data: [post] } : post);
    }

    if (url.includes("inbox/video/init")) {
      state.tiktok++;
      return json({ data: { publish_id: "p_1", upload_url: "https://tt.example/u" }, error: { code: "ok" } });
    }
    if (url.startsWith("https://tt.example")) return json({}, 201);
    if (url.includes("status/fetch"))
      return json({ data: { status: "SEND_TO_USER_INBOX" }, error: { code: "ok" } });
    throw new Error(`unexpected request: ${url} at ${now().toISOString()}`);
  };
  const fetch: Fetch = async (url, init = {}) => {
    state.requests.push({ url, method: init.method ?? "GET", body: String(init.body ?? "") });
    const forced = state.override.findIndex(([text]) => url.includes(text));
    const [entry] = forced < 0 ? [] : state.override.splice(forced, 1);
    return entry ? entry[1]() : answer(url, init);
  };
  return { state, fetch };
}
