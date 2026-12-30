import { execFileSync, execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { type Asset, checkLicenses, fromPyPI, type Input, policy } from "./license-rules.js";

type PnpmLicenses = Record<string, { name: string; versions: string[] }[]>;

const tracked = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean);

function installed(scope: "--prod" | "--dev"): Input["packages"] {
  // execSync: en Windows pnpm es un .cmd y necesita intérprete. La orden es constante.
  const output = execSync(`pnpm -r licenses list --json ${scope}`, { encoding: "utf8", maxBuffer: 2 ** 26 });
  if (!output.trim().startsWith("{")) return [];
  return Object.entries(JSON.parse(output) as PnpmLicenses).flatMap(([license, list]) =>
    list.flatMap(({ name, versions }) =>
      versions.map((version) => ({ name, version, license, dev: scope === "--dev" })),
    ),
  );
}

const uv = (args: string[]) =>
  execFileSync("uv", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });

function installedPython(): Input["packages"] {
  const shipped = new Set(
    [...uv(["export", "--locked", "--no-dev", "--no-hashes", "--no-header"]).matchAll(/^([\w.-]+)==/gm)].map(
      (match) => match[1],
    ),
  );
  const list = JSON.parse(uv(["run", "--locked", "pip-licenses", "--from=mixed", "--format=json"])) as {
    Name: string;
    Version: string;
    License: string;
  }[];
  return list.map((p) => {
    const name = p.Name.toLowerCase().replaceAll("_", "-");
    return {
      name,
      version: p.Version,
      license: fromPyPI(p.License, `${name}@${p.Version}`),
      dev: !shipped.has(name),
    };
  });
}

const lockedNames = [
  ...readFileSync("uv.lock", "utf8").matchAll(/^name = "(.+)"$/gm),
  ...readFileSync("pnpm-lock.yaml", "utf8").matchAll(/^ {2}'?((?:@[\w.-]+\/)?[\w.-]+)@[^:]+:/gm),
].map((match) => match[1] ?? "");

const assetFiles = Object.fromEntries(
  tracked
    .filter((path) => path.startsWith("assets/") && path !== "assets/licenses.json")
    .map((path) => [
      path.slice("assets/".length),
      createHash("sha256").update(readFileSync(path)).digest("hex"),
    ]),
);

if (lockedNames.length === 0) throw new Error("no se ha podido leer pnpm-lock.yaml");

const packages = [...installed("--prod"), ...installed("--dev"), ...installedPython()];
const problems = checkLicenses(
  {
    packages,
    lockedNames,
    sources: tracked
      .filter((path) => path.startsWith("compositions/"))
      .map((path) => ({ path, text: readFileSync(path, "utf8") })),
    assets: JSON.parse(readFileSync("assets/licenses.json", "utf8")) as Record<string, Asset>,
    assetFiles,
  },
  policy,
);

for (const problem of problems) console.error(problem);
console.log(
  `Licencias: ${packages.length} paquetes, ${lockedNames.length} nombres, ${problems.length} problemas`,
);
process.exitCode = problems.length ? 1 : 0;
