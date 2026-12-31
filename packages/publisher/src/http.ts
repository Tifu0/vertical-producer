import { type ErrorClass, PublishError, redact } from "./errors.js";

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
export type Json = Record<string, unknown>;

const TIMEOUT_MS = 30_000;

/** Seconds or a date. */
function retryAfter(response: Response, now: Date): number {
  const value = response.headers.get("retry-after");
  if (!value) return 0;
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now.getTime();
  return Number.isFinite(ms) ? Math.max(0, ms) : 0;
}

/**
 * `lost` is the class of an answer that never came. Before anything is published it can be repeated; once the order
 * has been sent, nobody knows whether it was carried out.
 */
export async function send(
  fetch: Fetch,
  url: string,
  init: RequestInit = {},
  lost: ErrorClass = "transient",
  timeoutMs = TIMEOUT_MS,
): Promise<Response> {
  let response: Response;
  try {
    // A redirect would take the token to another place.
    response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(timeoutMs), ...init });
  } catch (error) {
    throw new PublishError(lost, `no answer: ${redact((error as Error).message)}`);
  }
  if (response.status >= 500) throw new PublishError(lost, `the platform failed with ${response.status}`);
  if (response.status === 429)
    throw new PublishError("transient", "too many requests", retryAfter(response, new Date()));
  return response;
}

/** The JSON of a good answer. `explain` finds the class of an error that the status does not tell. */
export async function sendJson(
  fetch: Fetch,
  url: string,
  init: RequestInit = {},
  lost: ErrorClass = "transient",
  explain: (body: Json) => PublishError | null = () => null,
): Promise<Json> {
  const response = await send(fetch, url, init, lost);
  const text = await response.text().catch(() => {
    throw new PublishError(lost, "the answer was cut off");
  });
  let body: Json;
  try {
    body = JSON.parse(text) as Json;
  } catch {
    throw new PublishError(response.ok ? lost : "permanent", `unreadable answer (${response.status})`);
  }
  const known = explain(body);
  if (known) throw known;
  if (response.ok) return body;
  throw new PublishError(
    response.status === 401 ? "auth" : "permanent",
    `${response.status}: ${redact(text)}`,
  );
}

export const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
export const jsonBody = (token: string, body: unknown): RequestInit => ({
  method: "POST",
  headers: { ...bearer(token), "content-type": "application/json; charset=UTF-8" },
  body: JSON.stringify(body),
});
