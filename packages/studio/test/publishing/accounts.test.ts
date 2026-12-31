import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { DECOY } from "../../../publisher/test/setup.js";
import { accounts, parseAccounts } from "../../src/commands/accounts.js";
import { browser, fakePc, type Pc } from "./fixture.js";

let root: string;
let pc: Pc;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "vs-accounts-"));
  pc = fakePc(root);
});
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

const TOKENS = {
  ...{
    access_token: DECOY,
    refresh_token: DECOY,
    expires_in: 3600,
    refresh_expires_in: 86_400,
    open_id: "ext_1",
  },
};
const run = (command: string, tools = {}) => {
  const options = parseAccounts(command.split(" "));
  if (!options) throw new Error(`invalid: ${command}`);
  const fetch: typeof pc.tools.fetch = async (url, init) =>
    /oauth/.test(url) ? Response.json(TOKENS) : pc.tools.fetch(url, init);
  return accounts(options, root, pc.print, pc.secrets, { ...pc.tools, fetch, open: browser(), ...tools });
};

test("each platform is connected in its own way and nothing secret is seen", async () => {
  await run("connect youtube --locale es --profile prof_a11");
  await run("connect tiktok --locale es --profile prof_a11");
  await run("connect instagram --locale es --profile prof_a11");
  await run("connect x --locale es --profile prof_a11 --manual @clips");
  expect(await run("status")).toBe(0);
  expect(pc.lines.slice(-4)).toEqual([
    expect.stringMatching(
      /^active {2}instagram es @?u \(prof_a11, official_api, permission until 2027-03-01\)$/,
    ),
    expect.stringMatching(/^active {2}tiktok es .*tiktok_inbox, permission until/),
    "active  x es @clips (prof_a11, manual)",
    expect.stringMatching(/^active {2}youtube es .*official_api, permission until/),
  ]);
  expect(pc.asked).toHaveLength(5);
  expect(pc.lines.join()).not.toContain(DECOY);
  expect(readFileSync(join(root, "workspace/publish.db")).includes(DECOY)).toBe(false);
});

test("connecting again keeps the account, and does not ask for the app a second time", async () => {
  await run("connect youtube --locale es --profile prof_a11");
  await run("connect youtube --locale es --profile prof_a11");
  expect(pc.asked).toHaveLength(2);
  const [first, second] = pc.lines.filter((line) => line.startsWith("acc_"));
  expect(second).toBe(first);
});

test("an answer without the right state is ignored, and a no is a no", async () => {
  const command = "connect youtube --locale es --profile prof_a11";
  let status = 0;
  const intruder = (page: string) => {
    const back = new URL(String(new URL(page).searchParams.get("redirect_uri")));
    back.search = "?code=evil&state=guess";
    void fetch(back).then((response) => {
      status = response.status;
      browser((b) => b.searchParams.delete("code"))(page);
    });
  };
  await expect(run(command, { open: intruder })).rejects.toThrow(/was not given/);
  expect(status).toBe(404);
});

test("the command says what each platform allows", () => {
  const rest = "--locale es --profile prof_a11";
  expect(parseAccounts(`connect x ${rest}`.split(" "))).toBeNull();
  expect(parseAccounts(`connect youtube ${rest} --manual @a`.split(" "))).toBeNull();
  expect(parseAccounts(`connect tiktok ${rest} --manual @a`.split(" "))).not.toBeNull();
  expect(parseAccounts("connect youtube --locale fr --profile prof_a11".split(" "))).toBeNull();
});

test("a command that refuses leaves no key behind", async () => {
  const askSecret = () => Promise.reject(new Error("not a terminal"));
  const command = "connect instagram --locale es --profile prof_a11";
  await expect(run(command, { askSecret })).rejects.toThrow(/not a terminal/);
  expect(pc.kept.size).toBe(0);
});
