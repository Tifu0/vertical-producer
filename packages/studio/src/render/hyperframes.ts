import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { ProjectFile } from "./compile.js";

const packageFile = fileURLToPath(import.meta.resolve("hyperframes/package.json"));
export const HYPERFRAMES_VERSION: string = JSON.parse(readFileSync(packageFile, "utf8")).version;
const CLI = join(dirname(packageFile), "bin", "hyperframes.mjs");

const ENV = { HYPERFRAMES_NO_TELEMETRY: "1", HYPERFRAMES_NO_UPDATE_CHECK: "1", HYPERFRAMES_SKIP_SKILLS: "1" };
const CSP =
  "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:\" />";

async function hyperframes(args: readonly string[]): Promise<string> {
  try {
    const { stdout } = await promisify(execFile)(process.execPath, [CLI, ...args], {
      env: { ...process.env, ...ENV },
      maxBuffer: 64 * 1024 ** 2,
      windowsHide: true,
    });
    return stdout;
  } catch (error) {
    const { stdout = "", stderr = "" } = error as { stdout?: string; stderr?: string };
    throw new Error(
      `HyperFrames ha fallado: ${`${stdout}\n${stderr}`.trim().split("\n").slice(-15).join("\n")}`,
    );
  }
}

/** El Chrome con el que renderiza HyperFrames, para medir con el mismo motor. */
export const chromePath = async () => (await hyperframes(["browser", "path"])).trim();

/** Renderiza un proyecto. La CSP impide que la página pida nada fuera del servidor local de HyperFrames. */
export async function renderProject(files: readonly ProjectFile[], output: string): Promise<void> {
  mkdirSync(dirname(output), { recursive: true });
  const project = mkdtempSync(join(dirname(output), "render-"));
  const partial = join(project, "out.mp4");
  try {
    for (const { name, data } of files)
      writeFileSync(
        join(project, name),
        name === "index.html" ? data.toString("utf8").replace("<head>", `<head>\n${CSP}`) : data,
      );
    // Sin GPU, el mismo proyecto da los mismos fotogramas en cualquier máquina.
    const strict = ["--strict-all", "--no-best-effort", "--no-browser-gpu"];
    const args = ["render", project, "-o", partial, "--quality", "high", ...strict, "--quiet"];
    await hyperframes(args);
    renameSync(partial, output);
  } finally {
    rmSync(project, { recursive: true, force: true, maxRetries: 5 });
  }
}
