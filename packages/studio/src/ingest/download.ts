import { execFile, spawnSync } from "node:child_process";
import { readdirSync, realpathSync } from "node:fs";
import { isIP } from "node:net";
import { delimiter, join } from "node:path";
import { promisify } from "node:util";

export type YtDlp = { path: string; version: string };

/** Every copy in PATH. YouTube breaks old versions, so it matters which one runs. */
export function findYtDlp(): YtDlp[] {
  const name = process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp";
  const found = new Map<string, YtDlp>();
  for (const dir of (process.env.PATH ?? "").split(delimiter).filter(Boolean)) {
    const path = join(dir, name);
    const { status, stdout } = spawnSync(path, ["--version"], {
      encoding: "utf8",
      timeout: 30_000,
      windowsHide: true,
    });
    if (status === 0) found.set(realpathSync(path), { path, version: stdout.trim() });
  }
  return [...found.values()];
}

/** The versions are dates, so they sort as text. */
export const newestYtDlp = (copies: readonly YtDlp[]): YtDlp | undefined =>
  copies.reduce<YtDlp | undefined>((best, c) => (best && best.version >= c.version ? best : c), undefined);

export function downloadArgs(url: string, folder: string): string[] {
  const { protocol, hostname } = URL.canParse(url) ? new URL(url) : { protocol: "", hostname: "" };
  const local = isIP(hostname.replace(/^\[|\]$/g, "")) !== 0 || !hostname.includes(".");
  if (protocol !== "https:" || local) throw new Error(`URL not allowed: ${url}`);
  return [
    ...["--ignore-config", "--no-playlist", "--no-progress", "--max-filesize", "8G"],
    ...["-f", "bv*[height<=1080]+ba/b", "--merge-output-format", "mkv"],
    ...["-o", join(folder, "download.%(ext)s"), "--no-simulate", "--print", "%(title)j"],
    ...["--", url],
  ];
}

export async function download(url: string, folder: string): Promise<{ file: string; title: string }> {
  const args = downloadArgs(url, folder);
  const tool = newestYtDlp(findYtDlp());
  if (!tool) throw new Error("yt-dlp is not in PATH; download the video and use its path");
  const { stdout } = await promisify(execFile)(tool.path, args, { windowsHide: true }).catch(
    (error: { stderr?: string; message: string }) => {
      throw new Error(`could not download: ${error.stderr?.trim().split("\n").at(-1) || error.message}`);
    },
  );
  const [name] = readdirSync(folder);
  if (!name) throw new Error("could not download: the video exceeds 8 GB");
  return { file: join(folder, name), title: String(JSON.parse(stdout)) };
}
