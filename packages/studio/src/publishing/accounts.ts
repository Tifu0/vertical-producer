import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Locale } from "@vs/contracts";
import {
  type ApiPlatform,
  type Client,
  type ConsentPlatform,
  consentPage,
  exchangeCode,
  type Fetch,
  identify,
  type Row,
  type Sql,
  seal,
  type Tokens,
} from "@vs/publisher";
import type { Secrets } from "./secrets.js";

const CONSENT_MS = 5 * 60_000;
/** The panel of the app gives tokens of 60 days. */
const INSTAGRAM_TOKEN_MS = 60 * 24 * 3_600_000;

export type Owner = { profile: string; locale: Locale };
export type Session = {
  sql: Sql;
  /** Only asked for when there are tokens to seal: a command that refuses must not leave a new key behind. */
  key: () => Promise<CryptoKey>;
  secrets: Secrets;
  fetch: Fetch;
  now: () => Date;
  askSecret: (question: string) => Promise<string>;
  /** Shows Germán the page where he gives his consent. */
  open: (url: string) => void;
};

/** The app that Germán registered with the platform, or `null` if there is none yet. */
export async function clientOf(secrets: Secrets, platform: ApiPlatform): Promise<Client | null> {
  if (platform === "instagram") return null;
  const id = await secrets.get(`${platform}-client-id`);
  const secret = await secrets.get(`${platform}-client-secret`);
  return id && secret ? { id, secret } : null;
}

async function askClient({ secrets, askSecret }: Session, platform: ConsentPlatform): Promise<Client> {
  const known = await clientOf(secrets, platform);
  if (known) return known;
  const id = await askSecret(`${platform} client ID or key`);
  const secret = await askSecret(`${platform} client secret`);
  await secrets.set(`${platform}-client-id`, id);
  await secrets.set(`${platform}-client-secret`, secret);
  return { id, secret };
}

/** Waits for the browser to come back with the code. It only listens on this PC, and only to the right `state`. */
async function consent(session: Session, platform: ConsentPlatform, client: Client): Promise<Tokens> {
  const { fetch, now, open } = session;
  let answer = (_: URLSearchParams) => {};
  const answered = new Promise<URLSearchParams>((resolve) => {
    answer = resolve;
  });
  const server = createServer((request, response) => {
    const { pathname, searchParams } = new URL(request.url ?? "/", "http://127.0.0.1");
    const valid = pathname === "/callback/" && searchParams.get("state") === page.state;
    response.writeHead(valid ? 200 : 404, { "content-type": "text/plain; charset=utf-8" });
    response.end(valid ? "Listo. Ya puedes cerrar esta pestaña." : "");
    if (valid) answer(searchParams);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const redirectUri = `http://127.0.0.1:${(server.address() as AddressInfo).port}/callback/`;
  const page = await consentPage(platform, client, redirectUri);
  let timer: NodeJS.Timeout | undefined;
  try {
    open(page.url);
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("nobody answered in 5 minutes")), CONSENT_MS);
    });
    const code = (await Promise.race([answered, late])).get("code");
    if (!code) throw new Error("the permission was not given");
    return await exchangeCode(fetch, platform, client, { code, verifier: page.verifier, redirectUri }, now());
  } finally {
    clearTimeout(timer);
    server.closeAllConnections();
    server.close();
  }
}

async function askInstagram({ askSecret, now }: Session): Promise<Tokens> {
  const token = await askSecret("Instagram token, from the panel of your app");
  const accessExpiresAt = new Date(now().getTime() + INSTAGRAM_TOKEN_MS).toISOString();
  return { access: token, refresh: token, accessExpiresAt, refreshExpiresAt: null };
}

type Platform = ApiPlatform | "x";
type Known = { id: string; externalId: string | null; handle: string; tokens: Tokens | null };

/** The same account keeps its identifier, because its jobs and its sealed tokens carry it. */
async function save({ sql, key, now }: Session, platform: Platform, owner: Owner, known: Omit<Known, "id">) {
  const { externalId, handle, tokens } = known;
  const found = await sql(
    `SELECT id FROM social_accounts
     WHERE platform = :platform AND (handle = :handle OR external_account_id = :external)`,
    { platform, handle, external: externalId },
  );
  const id = String(found[0]?.id ?? `acc_${platform}_${randomBytes(4).toString("hex")}`);
  const mode = !tokens ? "manual" : platform === "tiktok" ? "tiktok_inbox" : "official_api";
  const none: Row = { access: null, refresh: null, access_expires_at: null, refresh_expires_at: null };
  await sql(
    `INSERT INTO social_accounts(id, profile_id, platform, locale, publish_mode, external_account_id, handle,
       access_token_enc, refresh_token_enc, access_expires_at, refresh_expires_at, updated_at)
     VALUES (:id, :profile, :platform, :locale, :mode, :external, :handle, :access, :refresh,
       :access_expires_at, :refresh_expires_at, :now)
     ON CONFLICT(id) DO UPDATE SET profile_id = excluded.profile_id, locale = excluded.locale,
       publish_mode = excluded.publish_mode, external_account_id = excluded.external_account_id,
       handle = excluded.handle, access_token_enc = excluded.access_token_enc,
       refresh_token_enc = excluded.refresh_token_enc, prev_refresh_token_enc = NULL,
       access_expires_at = excluded.access_expires_at, refresh_expires_at = excluded.refresh_expires_at,
       token_version = token_version + 1, refresh_lease_until = NULL, status = 'active',
       updated_at = excluded.updated_at`,
    {
      ...{ id, profile: owner.profile, platform, locale: owner.locale, mode, external: externalId, handle },
      ...(tokens ? await seal(await key(), id, tokens) : none),
      now: now().toISOString(),
    },
  );
  return { id, handle, mode };
}

/** An account without an API: Germán, or the agent in his browser, uploads the video. */
export const connectManual = (
  session: Session,
  platform: Exclude<Platform, "youtube">,
  owner: Owner,
  handle: string,
) => save(session, platform, owner, { externalId: null, handle, tokens: null });

export async function connect(session: Session, platform: ApiPlatform, owner: Owner) {
  const tokens =
    platform === "instagram"
      ? await askInstagram(session)
      : await consent(session, platform, await askClient(session, platform));
  const { id, handle } = await identify(session.fetch, platform, tokens.access);
  return save(session, platform, owner, { externalId: id, handle, tokens });
}

/** The active accounts of a flow in one language. */
export const accountsOf = (sql: Sql, { profile, locale }: Owner): Promise<Row[]> =>
  sql(
    `SELECT id, platform, publish_mode, handle FROM social_accounts
     WHERE profile_id = :profile AND locale = :locale AND status = 'active' ORDER BY platform`,
    { profile, locale },
  );
