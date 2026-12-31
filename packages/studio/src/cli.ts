import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { accounts, parseAccounts } from "./commands/accounts.js";
import { approve } from "./commands/approve.js";
import { batch, parseBatch } from "./commands/batch.js";
import { capture, parseCapture } from "./commands/capture.js";
import { cloud, parseCloud, rotateKey } from "./commands/cloud.js";
import { fitCommand, parseFit } from "./commands/fit.js";
import { gc, parseGc } from "./commands/gc.js";
import { ingest, parseIngest } from "./commands/ingest.js";
import { inspect } from "./commands/inspect.js";
import { localize, parseLocalize } from "./commands/localize.js";
import { patch } from "./commands/patch.js";
import { listPauses, listWords, parseSection } from "./commands/pauses.js";
import { parsePublish, publish } from "./commands/publish.js";
import { parseQa, qa } from "./commands/qa.js";
import { quota } from "./commands/quota.js";
import { parseRender, render } from "./commands/render.js";
import { review } from "./commands/review.js";
import { parseSay, say } from "./commands/say.js";
import { parseSheet, sheet } from "./commands/sheet.js";
import { parseStock, stock } from "./commands/stock.js";
import { parseVault, vault } from "./commands/vault.js";
import { migrate, migrations, openDatabase } from "./db.js";
import { diagnose, readFacts } from "./doctor.js";
import { withHeavyLock } from "./lock.js";
import { encodeMaster } from "./master/encode.js";
import { databasePath, safePath } from "./paths.js";

const USAGE = `Usage: vs <command>

  db migrate       create or update the local database
  doctor [--json]  check tools, disk and database
  inspect <folder|url>
                   extract the facts of an app without running it
  capture <flow> --brief <json>
                   photograph a journey through the app in light and dark
  quota [--plan]   what is left of the agy limits; with --plan, how many batches fit
  ingest <path|url> --rights own|licensed|permission [--note "<basis>"] [--lang en]
                   transcribe a long video and locate its shots and faces
  sheet <sha256> --at <second>
                   12 frames of an ingested video around that second
  sheet <sha256> --in <second> --out <second>
                   12 frames spread over a section
  words <sha256> --in <second> --out <second>
                   second at which each word of a section starts
  pauses <sha256> --in <second> --out <second>
                   pauses that can be removed from a section, ready for its scene
  say [--dry-run] [--lang en] "<text>" | --from <wav> [--lang en]
                   voice the text, or clean and time a recorded WAV voiceover
  stock search "<words>"
                   CC0 photos on a sheet; the words work better in English
  stock add <id>   download one of them and write down its license
  vault list [--mood <mood>] [--bpm 110-125]
                   tracks in the music bank that can be used
  vault add <track> --mood <mood> --bpm <tempo>
                   check, normalize and store a generated track
  master <input> <output>
                   normalize a video to the final format
  render <manifest> [--brief <json>]
                   voice, render, mix and run quality control
  fit <manifest> [--write]
                   fit each voiced scene's duration_sec and SFX offsets to its voice
  gc [--days <n>] [--dry-run]
                   remove stale files from workspace/cache/
  batch start <brief>
                   open a batch of three variants and say where their manifests go
  batch validate <batch>
                   check the three manifests and how different they are
  batch render <batch> [--only 1[,2]]
                   render the variants that are missing or have changed (or only chosen slots)
  batch finish <batch> [--only 1[,2]]
                   hand the rendered variants over for review and record the quota used
  batch discard <batch>
                   discard a generating or in-review batch and reject pending variants
  review <batch>   compare the three variants on one page
  patch <json>     apply the corrections of a review and render the next version
  approve <variant>
                   choose the winner of a batch; Germán confirms it
  localize <variant> [<json> [--hold]]
                   the winner in English; without the JSON, the texts to translate
  accounts connect <platform> --locale es|en --profile <profile> [--manual <@name>]
                   connect an account; --manual if its videos are uploaded by hand
  accounts status  accounts, and until when their permission lasts
  publish queue <variant> --at 2027-01-31T18:00 [--dry-run]
                   schedule an approved variant on its accounts
  publish run [--wait] [--local] [--dry-run]
                   publish from this PC; with --local, also what the cloud had
  publish list | cancel <job> | retry <job> | done <job> [--url <link>]
                   follow the queue and change it by hand
  publish kit <job>
                   open what is needed to post by hand
  publish pause --all | resume
                   stop everything, and go on
  cloud connect --account <id> --database <id> --worker <url> [--bucket <name>]
                   move the queue to Cloudflare
  cloud secrets    give the Worker its secrets
  keys rotate      seal the tokens again with another key
  qa <mp4> --manifest <json> [--brief <json>]
                   run the 22 checks and leave a contact sheet`;

type Print = (line: string) => void;

async function master(input: string, output: string, root: string, print: Print): Promise<number> {
  const [from, to] = [safePath(root, input), safePath(root, output)];
  await withHeavyLock(root, () => encodeMaster(from, to));
  print(`Master saved to ${output}`);
  return 0;
}

async function orError(job: Promise<number>, print: Print): Promise<number> {
  try {
    return await job;
  } catch (error) {
    print(`Error: ${(error as Error).message}`);
    return 1;
  }
}

/** Returns the exit code: 0 success, 1 failure, 2 incorrect usage. */
export async function run(args: readonly string[], root: string, print: Print): Promise<number> {
  const [command, input, output] = args;
  const sayOptions = command === "say" ? parseSay(args.slice(1)) : null;
  if (sayOptions) return orError(say(sayOptions, root, print), print);
  if (command === "master" && input && output && args.length === 3)
    return orError(master(input, output, root, print), print);
  if (command === "inspect" && input && args.length === 2) return orError(inspect(input, root, print), print);
  if (command === "review" && input && args.length === 2) return orError(review(input, root, print), print);
  if (command === "patch" && input && args.length === 2) return orError(patch(input, root, print), print);
  if (command === "approve" && input && args.length === 2) return orError(approve(input, root, print), print);
  const localizeOptions = command === "localize" ? parseLocalize(args.slice(1)) : null;
  if (localizeOptions) return orError(localize(localizeOptions, root, print), print);
  const accountOptions = command === "accounts" ? parseAccounts(args.slice(1)) : null;
  if (accountOptions) return orError(accounts(accountOptions, root, print), print);
  const publishOptions = command === "publish" ? parsePublish(args.slice(1)) : null;
  if (publishOptions) return orError(publish(publishOptions, root, print), print);
  const cloudOptions = command === "cloud" ? parseCloud(args.slice(1)) : null;
  if (cloudOptions) return orError(cloud(cloudOptions, root, print), print);
  const captureOptions = command === "capture" ? parseCapture(args.slice(1)) : null;
  if (captureOptions) return orError(capture(captureOptions, root, print), print);
  const renderOptions = command === "render" ? parseRender(args.slice(1)) : null;
  if (renderOptions) return orError(render(renderOptions, root, print), print);
  const fitOptions = command === "fit" ? parseFit(args.slice(1)) : null;
  if (fitOptions) return orError(fitCommand(fitOptions, root, print), print);
  const gcOptions = command === "gc" ? parseGc(args.slice(1)) : null;
  if (gcOptions) return orError(Promise.resolve(gc(gcOptions, root, print)), print);
  const ingestOptions = command === "ingest" ? parseIngest(args.slice(1)) : null;
  if (ingestOptions) return orError(ingest(ingestOptions, root, print), print);
  const sheetOptions = command === "sheet" ? parseSheet(args.slice(1)) : null;
  if (sheetOptions) return orError(sheet(sheetOptions, root, print), print);
  const list = command === "pauses" ? listPauses : command === "words" ? listWords : null;
  const section = list && parseSection(args.slice(1));
  if (list && section) return orError(list(section, root, print), print);
  const batchOptions = command === "batch" ? parseBatch(args.slice(1)) : null;
  if (batchOptions) return orError(batch(batchOptions, root, print), print);
  const stockOptions = command === "stock" ? parseStock(args.slice(1)) : null;
  if (stockOptions) return orError(stock(stockOptions, root, print), print);
  const vaultOptions = command === "vault" ? parseVault(args.slice(1)) : null;
  if (vaultOptions) return orError(vault(vaultOptions, root, print), print);
  const qaOptions = command === "qa" ? parseQa(args.slice(1)) : null;
  if (qaOptions) return orError(qa(qaOptions, root, print), print);
  switch (args.join(" ")) {
    case "db migrate": {
      const db = openDatabase(databasePath(root));
      try {
        print(`Migrations applied: ${migrate(db, migrations("local"))}`);
      } finally {
        db.close();
      }
      return 0;
    }
    case "doctor":
    case "doctor --json": {
      const report = diagnose(readFacts(root));
      if (args.includes("--json")) print(JSON.stringify(report, null, 2));
      else for (const c of report.checks) print(`${c.status.padEnd(5)} ${c.id.padEnd(10)} ${c.detail}`);
      return report.ok ? 0 : 1;
    }
    case "keys rotate":
      return orError(rotateKey(root, print), print);
    case "quota":
    case "quota --plan":
      return quota(args.includes("--plan"), root, print);
    default:
      print(USAGE);
      return 2;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(import.meta.dirname, "../../..");
  process.exitCode = await run(process.argv.slice(2), root, console.log);
}
