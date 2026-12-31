import { decrypt, encrypt } from "./crypto.js";
import { PublishError } from "./errors.js";
import type { ApiPlatform, Tokens } from "./oauth.js";
import type { Row, Sql } from "./sql.js";

/** Renewed when less than this is left. */
const MARGIN_MS: Record<ApiPlatform, number> = {
  youtube: 5 * 60_000,
  instagram: 14 * 24 * 3_600_000,
  tiktok: 2 * 3_600_000,
};
const LEASE_MS = 60_000;

export type TokenStore = {
  sql: Sql;
  key: CryptoKey;
  now: () => Date;
  renew: (platform: ApiPlatform, refresh: string) => Promise<Tokens>;
};

export const TOKEN_FIELDS = ["access_token_enc", "refresh_token_enc", "prev_refresh_token_enc"] as const;
type Field = (typeof TOKEN_FIELDS)[number];

/** Both refresh tokens open with the same place: the previous one is copied inside the database, still sealed. */
export const placeOf = (account: string, field: Field) =>
  `${account}|${field.replace("prev_", "").replace("_enc", "")}`;

export const seal = async (key: CryptoKey, account: string, tokens: Tokens) => ({
  access: await encrypt(key, tokens.access, placeOf(account, "access_token_enc")),
  refresh: await encrypt(key, tokens.refresh, placeOf(account, "refresh_token_enc")),
  access_expires_at: tokens.accessExpiresAt,
  refresh_expires_at: tokens.refreshExpiresAt,
});

const openField = (key: CryptoKey, account: Row, field: Field) =>
  decrypt(key, String(account[field]), placeOf(String(account.id), field));

/** The current token and, if the platform rejects it, the one before: a crash may have left the new one unsaved. */
async function renewWithEither({ key, renew }: TokenStore, account: Row): Promise<Tokens> {
  const platform = account.platform as ApiPlatform;
  try {
    return await renew(platform, await openField(key, account, "refresh_token_enc"));
  } catch (error) {
    if (!(error instanceof PublishError) || error.kind !== "auth" || !account.prev_refresh_token_enc)
      throw error;
    return renew(platform, await openField(key, account, "prev_refresh_token_enc"));
  }
}

/** A token that works now, renewed if it is about to expire. Only one process renews at a time. */
export async function accessToken(store: TokenStore, id: string): Promise<string> {
  const { sql, key, now } = store;
  const [account] = await sql("SELECT * FROM social_accounts WHERE id = :id", { id });
  if (account?.status !== "active") throw new PublishError("auth", `${id} is not connected`);
  const left = Date.parse(String(account.access_expires_at)) - now().getTime();
  const current = () => openField(key, account, "access_token_enc");
  if (left > MARGIN_MS[account.platform as ApiPlatform]) return current();

  const token_version = account.token_version ?? null;
  const lease = await sql(
    `UPDATE social_accounts SET refresh_lease_until = :until
     WHERE id = :id AND token_version = :token_version
       AND (refresh_lease_until IS NULL OR refresh_lease_until < :now)
     RETURNING id`,
    {
      ...{ id, token_version, now: now().toISOString() },
      until: new Date(now().getTime() + LEASE_MS).toISOString(),
    },
  );
  if (lease.length === 0) {
    if (left > 0) return current();
    throw new PublishError("transient", "another process is renewing the token");
  }
  let tokens: Tokens;
  try {
    tokens = await renewWithEither(store, account);
  } catch (error) {
    const lost = error instanceof PublishError && error.kind === "auth";
    await sql(
      `UPDATE social_accounts SET refresh_lease_until = NULL, status = :status
       WHERE id = :id AND token_version = :token_version`,
      { id, token_version, status: lost ? "needs_reauth" : "active" },
    );
    if (!lost && left > 0) return current();
    throw error;
  }
  const sealed = await seal(key, id, tokens);
  // One statement: with two, a crash in between would lose the only token that still works.
  const saved = await sql(
    `UPDATE social_accounts SET prev_refresh_token_enc = refresh_token_enc, refresh_token_enc = :refresh,
       access_token_enc = :access, access_expires_at = :access_expires_at,
       refresh_expires_at = :refresh_expires_at, token_version = token_version + 1, refresh_lease_until = NULL,
       updated_at = :now
     WHERE id = :id AND token_version = :token_version RETURNING id`,
    { ...sealed, id, token_version, now: now().toISOString() },
  );
  if (saved.length === 0) throw new PublishError("transient", "the token changed while it was being renewed");
  return tokens.access;
}
