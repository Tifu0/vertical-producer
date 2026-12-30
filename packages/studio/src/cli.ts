import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseQa, qa } from "./commands/qa.js";
import { parseRender, render } from "./commands/render.js";
import { parseSay, say } from "./commands/say.js";
import { parseVault, vault } from "./commands/vault.js";
import { localMigrations, migrate, openDatabase } from "./db.js";
import { diagnose, readFacts } from "./doctor.js";
import { withHeavyLock } from "./lock.js";
import { encodeMaster } from "./master/encode.js";
import { databasePath, safePath } from "./paths.js";

const USAGE = `Uso: vs <comando>

  db migrate       crea o actualiza la base de datos local
  doctor [--json]  comprueba herramientas, disco y base de datos
  say [--dry-run] [--lang en] "<texto>"
                   locuta el texto; con --dry-run solo enseña lo que dirá la voz
  vault list [--mood <ánimo>] [--bpm 110-125]
                   pistas del banco de música que se pueden usar
  vault add <pista> --mood <ánimo> --bpm <tempo>
                   comprueba, normaliza y guarda una pista generada
  master <entrada> <salida>
                   normaliza un vídeo al formato final
  render <manifiesto> [--brief <json>]
                   locuta, renderiza, mezcla y pasa el control de calidad
  qa <mp4> --manifest <json> [--brief <json>]
                   pasa los 21 controles y deja una hoja de contacto`;

type Print = (line: string) => void;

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
  const sayOptions = command === "say" ? parseSay(args.slice(1)) : null;
  if (sayOptions) return orError(say(sayOptions, root, print), print);
  if (command === "master" && input && output && args.length === 3)
    return orError(master(input, output, root, print), print);
  const renderOptions = command === "render" ? parseRender(args.slice(1)) : null;
  if (renderOptions) return orError(render(renderOptions, root, print), print);
  const vaultOptions = command === "vault" ? parseVault(args.slice(1)) : null;
  if (vaultOptions) return orError(vault(vaultOptions, root, print), print);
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
