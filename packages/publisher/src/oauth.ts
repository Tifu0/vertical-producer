import { PublishError } from "./errors.js";
import { bearer, type Fetch, type Json, sendJson } from "./http.js";

export type ApiPlatform = "youtube" | "instagram" | "tiktok";
export type Client = { id: string; secret: string };
export type Tokens = {
  access: string;
  refresh: string;
  accessExpiresAt: string;
  refreshExpiresAt: string | null;
};

const INSTAGRAM = "https://graph.instagram.com";

/** The platforms that open a consent page. Instagram gives its token in the panel of the app. */
const CONSENT = {
  youtube: {
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    clientId: "client_id",
    scope: [
      "https://www.googleapis.com/auth/youtube.upload",
      "https://www.googleapis.com/auth/youtube.readonly",
      "https://www.googleapis.com/auth/yt-analytics.readonly",
    ].join(" "),
    // Without these, Google gives no refresh token the second time.
    extra: { access_type: "offline", prompt: "consent" },
  },
  tiktok: {
    authorize: "https://www.tiktok.com/v2/auth/authorize/",
    token: "https://open.tiktokapis.com/v2/oauth/token/",
    clientId: "client_key",
    scope: "user.info.basic,video.upload",
    extra: {},
  },
} as const;
export type ConsentPlatform = keyof typeof CONSENT;

const random = () =>
  [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");

async function challenge(platform: ConsentPlatform, verifier: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  // TikTok asks for hexadecimal, against RFC 7636.
  if (platform === "tiktok") return [...hash].map((b) => b.toString(16).padStart(2, "0")).join("");
  return btoa(String.fromCharCode(...hash))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

/** The page where Germán gives his consent. `state` and `verifier` are only good for this one time. */
export async function consentPage(platform: ConsentPlatform, client: Client, redirectUri: string) {
  const { authorize, clientId, scope, extra } = CONSENT[platform];
  const [state, verifier] = [random(), random()];
  const query = new URLSearchParams({
    ...{ [clientId]: client.id, redirect_uri: redirectUri, response_type: "code", scope, state },
    ...{ code_challenge: await challenge(platform, verifier), code_challenge_method: "S256", ...extra },
  });
  return { url: `${authorize}?${query}`, state, verifier };
}

const inSeconds = (now: Date, seconds: unknown) =>
  new Date(now.getTime() + Number(seconds) * 1000).toISOString();

/** Google and TikTok say it in the body; the status is 400. */
const rejected = (body: Json) =>
  typeof body.error === "string"
    ? new PublishError(
        body.error === "invalid_grant" || body.error === "invalid_request" ? "auth" : "permanent",
        `authorization rejected: ${body.error}`,
      )
    : null;

async function askTokens(
  fetch: Fetch,
  platform: ConsentPlatform,
  client: Client,
  form: Record<string, string>,
  now: Date,
): Promise<Tokens> {
  const { token, clientId } = CONSENT[platform];
  const body = new URLSearchParams({ [clientId]: client.id, client_secret: client.secret, ...form });
  const answer = await sendJson(fetch, token, { method: "POST", body }, "transient", rejected);
  const refresh = answer.refresh_token ?? form.refresh_token;
  if (typeof answer.access_token !== "string" || typeof refresh !== "string")
    throw new PublishError("auth", "the platform gave no lasting permission: connect the account again");
  return {
    ...{ access: answer.access_token, refresh, accessExpiresAt: inSeconds(now, answer.expires_in) },
    refreshExpiresAt: answer.refresh_expires_in ? inSeconds(now, answer.refresh_expires_in) : null,
  };
}

export const exchangeCode = (
  fetch: Fetch,
  platform: ConsentPlatform,
  client: Client,
  grant: { code: string; verifier: string; redirectUri: string },
  now: Date,
): Promise<Tokens> =>
  askTokens(
    ...([fetch, platform, client] as const),
    {
      ...{ grant_type: "authorization_code", code: grant.code },
      ...{ code_verifier: grant.verifier, redirect_uri: grant.redirectUri },
    },
    now,
  );

/** On Instagram the same token is renewed, from its second day on. */
export async function renew(
  fetch: Fetch,
  platform: ApiPlatform,
  client: Client | null,
  refresh: string,
  now: Date,
): Promise<Tokens> {
  if (platform !== "instagram") {
    if (!client) throw new Error(`the ${platform} app is not configured`);
    return askTokens(fetch, platform, client, { grant_type: "refresh_token", refresh_token: refresh }, now);
  }
  const query = new URLSearchParams({ grant_type: "ig_refresh_token", access_token: refresh });
  const answer = await sendJson(
    fetch,
    `${INSTAGRAM}/refresh_access_token?${query}`,
    {},
    "transient",
    expired,
  );
  const access = String(answer.access_token);
  return {
    access,
    refresh: access,
    accessExpiresAt: inSeconds(now, answer.expires_in),
    refreshExpiresAt: null,
  };
}

/** Meta answers 400 with code 190 when a token no longer works. */
export const expired = (body: Json): PublishError | null => {
  const error = body.error as { code?: number; message?: string } | undefined;
  return error?.code === 190 ? new PublishError("auth", "Instagram no longer accepts the token") : null;
};

/** Whose token it is. It is asked again before publishing, so that nothing goes to another account. */
export async function identify(
  fetch: Fetch,
  platform: ApiPlatform,
  token: string,
): Promise<{ id: string; handle: string }> {
  const headers = bearer(token);
  if (platform === "instagram") {
    const url = `${INSTAGRAM}/me?fields=user_id,username`;
    const answer = await sendJson(fetch, url, { headers }, "transient", expired);
    const me = (Array.isArray(answer.data) ? answer.data[0] : answer) as Json;
    return { id: String(me.user_id), handle: String(me.username) };
  }
  if (platform === "tiktok") {
    const url = "https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name";
    const { user } = (await sendJson(fetch, url, { headers })).data as { user: Json };
    return { id: String(user.open_id), handle: String(user.display_name) };
  }
  const url = "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true";
  const [channel] = ((await sendJson(fetch, url, { headers })).items ?? []) as {
    id: string;
    snippet: { title: string; customUrl?: string };
  }[];
  if (!channel) throw new PublishError("permanent", "this Google account has no YouTube channel");
  return { id: channel.id, handle: channel.snippet.customUrl ?? channel.snippet.title };
}
