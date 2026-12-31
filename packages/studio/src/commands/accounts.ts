import { spawn } from "node:child_process";
import { parseArgs } from "node:util";
import { Id, Locale, Platform } from "@vs/contracts";
import { connect, connectManual, type Session } from "../publishing/accounts.js";
import { type Secrets, systemSecrets } from "../publishing/secrets.js";
import { openStore, tokenKey } from "../publishing/store.js";
import { askSecret } from "../publishing/terminal.js";

type Print = (line: string) => void;

/** With the default browser, without a shell: the address carries characters that `cmd` would interpret. */
export function openInBrowser(url: string): void {
  const [command, ...args] =
    process.platform === "win32" ? ["rundll32", "url.dll,FileProtocolHandler", url] : ["xdg-open", url];
  spawn(command as string, args, { detached: true, stdio: "ignore" })
    .once("error", () => {})
    .unref();
}

/** `null` if the arguments are not valid. */
export function parseAccounts(args: readonly string[]) {
  try {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { locale: { type: "string" }, profile: { type: "string" }, manual: { type: "string" } },
    });
    const [action, name, ...rest] = positionals;
    if (action === "status" && args.length === 1) return { action } as const;
    const platform = Platform.safeParse(name);
    const locale = Locale.safeParse(values.locale);
    const profile = Id.safeParse(values.profile);
    if (action !== "connect" || rest.length > 0) return null;
    if (!platform.success || !locale.success || !profile.success) return null;
    // YouTube is always free through its API, and X never is.
    if (platform.data === (values.manual ? "youtube" : "x")) return null;
    return {
      ...{ action, platform: platform.data, manual: values.manual },
      owner: { profile: profile.data, locale: locale.data },
    } as const;
  } catch {
    return null;
  }
}

export async function accounts(
  options: NonNullable<ReturnType<typeof parseAccounts>>,
  root: string,
  print: Print,
  secrets: Secrets = systemSecrets,
  tools: Partial<Session> = {},
): Promise<number> {
  const store = await openStore(root, secrets, tools.fetch ?? fetch);
  try {
    if (options.action === "status") {
      const rows = await store.sql(
        `SELECT platform, locale, handle, profile_id, publish_mode, status, access_expires_at, refresh_expires_at
         FROM social_accounts ORDER BY profile_id, platform`,
      );
      if (rows.length === 0) print("there are no accounts: vs accounts connect");
      for (const r of rows) {
        // The access of YouTube and TikTok renews itself; what runs out is the permission behind it.
        const until = r.platform === "instagram" ? r.access_expires_at : r.refresh_expires_at;
        const end = until ? `, permission until ${String(until).slice(0, 10)}` : "";
        print(
          `${r.status}  ${r.platform} ${r.locale} ${r.handle} (${r.profile_id}, ${r.publish_mode}${end})`,
        );
      }
      return rows.every((r) => r.status === "active") ? 0 : 1;
    }
    const session: Session = {
      ...{ sql: store.sql, secrets, fetch, now: () => new Date(), askSecret, key: () => tokenKey(secrets) },
      open: (url) => {
        print(`Open this page if the browser does not: ${url}`);
        openInBrowser(url);
      },
      ...tools,
    };
    const { platform, manual, owner } = options;
    const saved =
      manual && platform !== "youtube"
        ? await connectManual(session, platform, owner, manual)
        : await connect(session, platform as "youtube", owner);
    print(`${saved.id}: ${platform} ${saved.handle} (${saved.mode})`);
    return 0;
  } finally {
    store.close();
  }
}
