import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { normalize } from "./audio/normalize/index.js";
import { parseQa, qa } from "./commands/qa.js";
import { localMigrations, migrate, openDatabase } from "./db.js";
import { diagnose, readFacts } from "./doctor.js";
import { withHeavyLock } from "./lock.js";
import { encodeMaster } from "./master/encode.js";
import { databasePath, safePath } from "./paths.js";

const USAGE = `Uso: vs <comando>

  db migrate       crea o actualiza la base de datos local
  doctor [--json]  comprueba herramientas, disco y base de datos
  say --dry-run [--lang en] "<texto>"
                   enseña el texto tal como lo dirá la voz
  master <entrada> <salida>
                   normaliza un vídeo al formato final
  qa <mp4> --manifest <json> [--brief <json>]
                   pasa los 21 controles y deja una hoja de contacto`;

type Print = (line: string) => void;

function say(args: readonly string[], print: Print): number {
  let parsed: ReturnType<typeof parseSay>;
  try {
    parsed = parseSay(args);
  } catch {
    print(USAGE);
    return 2;
  }
  const { values, positionals } = parsed;
  const [text] = positionals;
  // Sin --dry-run hace falta un motor de voz, que llega con S1-09.
  if (!values["dry-run"] || !text || positionals.length > 1 || !["es", "en"].includes(values.lang)) {
    print(USAGE);
    return 2;
  }
  try {
    print(normalize(text, values.lang as "es" | "en"));
    return 0;
  } catch (e) {
    print(`Error: ${(e as Error).message}`);
    return 1;
  }
}

const parseSay = (args: readonly string[]) =>
  parseArgs({
    args: [...args],
    allowPositionals: true,
    options: { "dry-run": { type: "boolean" }, lang: { type: "string", default: "es" } },
  });

async function master(input: string, output: string, root: string, print: Print): Promise<number> {
  const [from, to] = [safePath(root, input), safePath(root, output)];
  await withHeavyLock(root, () => encodeMaster(from, to));
  print(`Máster guardado en ${output}`);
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

/** Devuelve el código de salida: 0 bien, 1 fallo, 2 uso incorrecto. */
export async function run(args: readonly string[], root: string, print: Print): Promise<number> {
  const [command, input, output] = args;
  if (command === "say") return say(args.slice(1), print);
  if (command === "master" && input && output && args.length === 3)
    return orError(master(input, output, root, print), print);
  const qaOptions = command === "qa" ? parseQa(args.slice(1)) : null;
  if (qaOptions) return orError(qa(qaOptions, root, print), print);
  switch (args.join(" ")) {
    case "db migrate": {
      const db = openDatabase(databasePath(root));
      try {
        print(`Migraciones aplicadas: ${migrate(db, localMigrations())}`);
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
    default:
      print(USAGE);
      return 2;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(import.meta.dirname, "../../..");
  process.exitCode = await run(process.argv.slice(2), root, console.log);
}
