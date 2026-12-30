import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { normalize } from "./audio/normalize/index.js";
import { localMigrations, migrate, openDatabase } from "./db.js";
import { diagnose, readFacts } from "./doctor.js";
import { databasePath } from "./paths.js";

const USAGE = `Uso: vs <comando>

  db migrate       crea o actualiza la base de datos local
  doctor [--json]  comprueba herramientas, disco y base de datos
  say --dry-run [--lang en] "<texto>"
                   enseña el texto tal como lo dirá la voz`;

function say(args: readonly string[], print: (line: string) => void): number {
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
    print((e as Error).message);
    return 1;
  }
}

const parseSay = (args: readonly string[]) =>
  parseArgs({
    args: [...args],
    allowPositionals: true,
    options: { "dry-run": { type: "boolean" }, lang: { type: "string", default: "es" } },
  });

/** Devuelve el código de salida: 0 bien, 1 fallo, 2 uso incorrecto. */
export function run(args: readonly string[], root: string, print: (line: string) => void): number {
  if (args[0] === "say") return say(args.slice(1), print);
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
  process.exitCode = run(process.argv.slice(2), root, console.log);
}
