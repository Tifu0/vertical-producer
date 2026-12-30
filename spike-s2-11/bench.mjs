// node bench.mjs <hyperframes package dir> <project dir> <out.mp4> [render flags]
// Prints seconds, seconds per second of video, peak memory taken from the machine and the hash of the decoded frames.
import { execFileSync, spawn } from "node:child_process";
import { freemem } from "node:os";
import { join } from "node:path";
const [hf, project, out, ...flags] = process.argv.slice(2);
const env = { ...process.env, HYPERFRAMES_NO_TELEMETRY: "1", HYPERFRAMES_NO_UPDATE_CHECK: "1", HYPERFRAMES_SKIP_SKILLS: "1" };
const before = freemem();
let lowest = before;
const timer = setInterval(() => { lowest = Math.min(lowest, freemem()); }, 250);
const start = performance.now();
const child = spawn(process.execPath, [join(hf, "bin", "hyperframes.mjs"), "render", project, "-o", out, "--quality", "high", "--strict-all", "--no-best-effort", ...flags], { env, windowsHide: true });
let log = "";
for (const s of [child.stdout, child.stderr]) s.on("data", (d) => { log += d; });
child.on("close", (code) => {
  clearInterval(timer);
  const seconds = (performance.now() - start) / 1000;
  if (code) { console.log(log.slice(-3000)); process.exit(code); }
  const md5 = execFileSync("ffmpeg", ["-v", "error", "-i", out, "-map", "0:v", "-f", "md5", "-"], { encoding: "utf8" }).trim();
  console.log(JSON.stringify({ flags: flags.join(" "), seconds: +seconds.toFixed(1), perVideoSecond: +(seconds / (+process.env.VIDEO_S || 10)).toFixed(2), peakGB: +((before - lowest) / 1e9).toFixed(2), md5 }));
  if (process.env.LOG) console.log(log.slice(-3500));
});
