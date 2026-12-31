import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fakePlatforms } from "../../../publisher/test/platforms.js";
import { Clock, DECOY } from "../../../publisher/test/setup.js";
import { workspaceDir } from "../../src/paths.js";
import type { Session } from "../../src/publishing/accounts.js";
import type { SecretName, Secrets } from "../../src/publishing/secrets.js";

/** A PC without Windows: its secrets in memory, a clock of its own and the platforms pretended. */
export function fakePc(root: string) {
  mkdirSync(workspaceDir(root), { recursive: true });
  const clock = new Clock();
  const { state, fetch: platforms } = fakePlatforms(clock.now);
  const kept = new Map<SecretName, string>();
  const secrets: Secrets = {
    get: async (name) => kept.get(name) ?? null,
    set: async (name, value) => void kept.set(name, value),
  };
  const lines: string[] = [];
  const opened: string[] = [];
  const asked: string[] = [];
  const tools = {
    ...{ secrets, now: clock.now, fetch: platforms },
    askSecret: async (question: string) => {
      asked.push(question);
      return DECOY;
    },
    open: (url: string) => void opened.push(url),
    sleep: async (ms: number) => clock.advance(ms / 60_000),
  };
  return {
    clock,
    state,
    kept,
    secrets,
    lines,
    opened,
    asked,
    tools,
    print: (line: string) => void lines.push(line),
  };
}
export type Pc = ReturnType<typeof fakePc>;

/** The browser of someone who accepts, or who does whatever the test says with the address of the way back. */
export const browser =
  (answer: (back: URL) => void = () => {}): Session["open"] =>
  (page) => {
    const asked = new URL(page).searchParams;
    const back = new URL(String(asked.get("redirect_uri")));
    back.searchParams.set("code", "the-code");
    back.searchParams.set("state", String(asked.get("state")));
    answer(back);
    void fetch(back);
  };

export const CLOUD = {
  ...{ account_id: "a".repeat(32), database_id: "5f0c1a2b-3c4d-4e5f-8a9b-0c1d2e3f4a5b" },
  ...{ bucket: "vertical-publisher" as string | null, worker_url: "https://vertical.example.workers.dev" },
};
export const writeCloud = (root: string) =>
  writeFileSync(join(workspaceDir(root), "cloud.json"), JSON.stringify(CLOUD));
