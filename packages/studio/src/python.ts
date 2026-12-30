import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { workspaceDir } from "./paths.js";

const PACKAGE = join(import.meta.dirname, "../../../python/vs_media");

/** Models are downloaded here the first time. */
export const modelsDir = (root: string, name: string) => join(workspaceDir(root), "models", name);

/**
 * Changes with the module's code, which holds the model and its settings. That way only Python knows
 * which model it uses, and a result made by another one is never taken from the cache.
 */
export const moduleId = (module: string): string =>
  createHash("sha256")
    .update(readFileSync(join(PACKAGE, `${module}.py`), "utf8").replaceAll("\r\n", "\n"))
    .digest("hex")
    .slice(0, 12);

/** Runs a vs_media module and returns the JSON it prints. */
export async function runPython(root: string, module: string, args: readonly string[]): Promise<unknown> {
  const command = ["run", "--locked", "--no-dev", "python", "-m", `vs_media.${module}`, ...args];
  const { stdout } = await promisify(execFile)("uv", command, {
    cwd: root,
    env: { ...process.env, PYTHONPATH: join(root, "python") },
    maxBuffer: 256 * 1024 ** 2,
    windowsHide: true,
  }).catch((error: { stderr?: string; message: string }) => {
    throw new Error(error.stderr?.trim().split("\n").at(-1) || error.message);
  });
  return JSON.parse(stdout);
}
