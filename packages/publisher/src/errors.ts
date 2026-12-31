/** What to do about each class is in specs.md §7.3. */
export type ErrorClass = "transient" | "auth" | "permanent" | "ambiguous";

export class PublishError extends Error {
  constructor(
    readonly kind: ErrorClass,
    message: string,
    readonly retryAfterMs = 0,
  ) {
    super(message);
  }
}

const SECRETS = [
  /\b(Bearer|OAuth)\s+[^\s"',]+/gi,
  /((?:access_token|refresh_token|client_secret|code_verifier|code|token|upload_id)["']?\s*[=:]\s*["']?)[^\s"'&,}]+/gi,
  // A signed URL is a credential: only where it points to is kept.
  /(https?:\/\/[^\s"'?]+)\?[^\s"']*/gi,
];

/** Every text that leaves the publisher goes through here: logs, `last_error` and `--dry-run`. */
export const redact = (text: string): string =>
  SECRETS.reduce((clean, secret) => clean.replace(secret, "$1 [hidden]"), text).slice(0, 500);
