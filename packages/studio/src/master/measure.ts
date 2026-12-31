import { createHash } from "node:crypto";
import {
  closeSync,
  existsSync,
  fstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import { ffmpeg } from "../ffmpeg.js";

const LOUDNORM = "loudnorm=I=-16:TP=-1.5:LRA=11";

export type Loudness = { lufs: number; truePeak: number; range: number; threshold: number; offset: number };

export function measureLoudness(file: string): Loudness {
  const log = ffmpeg([
    "-i",
    file,
    "-map",
    "0:a:0",
    "-af",
    `${LOUDNORM}:print_format=json`,
    "-f",
    "null",
    "-",
  ]);
  const json = JSON.parse(log.slice(log.lastIndexOf("{"), log.lastIndexOf("}") + 1));
  return {
    lufs: Number(json.input_i),
    truePeak: Number(json.input_tp),
    range: Number(json.input_lra),
    threshold: Number(json.input_thresh),
    offset: Number(json.target_offset),
  };
}

/** Caches loudness by content hash so repeated mixes skip redundant FFmpeg passes. */
export function cachedLoudness(file: string, cacheFile: string): Loudness {
  const key = createHash("sha256").update(readFileSync(file)).digest("hex");
  let entries: Record<string, Loudness> = {};
  if (existsSync(cacheFile)) {
    try {
      entries = JSON.parse(readFileSync(cacheFile, "utf8")) as Record<string, Loudness>;
    } catch {
      entries = {};
    }
  }
  const hit = entries[key];
  if (hit && Number.isFinite(hit.lufs)) return hit;
  const measured = measureLoudness(file);
  if (Number.isFinite(measured.lufs)) {
    entries[key] = measured;
    mkdirSync(dirname(cacheFile), { recursive: true });
    writeFileSync(`${cacheFile}.part`, JSON.stringify(entries));
    renameSync(`${cacheFile}.part`, cacheFile);
  }
  return measured;
}

/** Second pass: normalizes with what the first one measured. */
export function loudnormFilter(file: string): string {
  const m = measureLoudness(file);
  if (!Number.isFinite(m.lufs)) throw new Error("the audio is silent and cannot be normalized");
  const measured = `measured_I=${m.lufs}:measured_TP=${m.truePeak}:measured_LRA=${m.range}`;
  return `${LOUDNORM}:${measured}:measured_thresh=${m.threshold}:offset=${m.offset}:linear=true`;
}

type Box = { type: string; start: number; end: number };

function* boxes(fd: number, from: number, to: number): Generator<Box> {
  const header = Buffer.alloc(16);
  for (let at = from; at + 8 <= to; ) {
    header.fill(0);
    readSync(fd, header, 0, 16, at);
    const short = header.readUInt32BE(0);
    // ISO 14496-12: 1 means a 64-bit size follows; 0, up to the end of the file.
    const headerSize = short === 1 ? 16 : 8;
    const size = short === 1 ? Number(header.readBigUInt64BE(8)) : short === 0 ? to - at : short;
    if (size < headerSize || at + size > to) throw new Error(`MP4 damaged at byte ${at}`);
    yield { type: header.toString("latin1", 4, 8), start: at + headerSize, end: at + size };
    at += size;
  }
}

/** FFprobe reports neither the box order nor the edit lists, so they are read from the file. */
export function inspectContainer(file: string): { moovFirst: boolean; editLists: number } {
  const fd = openSync(file, "r");
  try {
    const children = (parents: Box[], type: string) =>
      parents.flatMap((p) => [...boxes(fd, p.start, p.end)].filter((b) => b.type === type));
    const top = [...boxes(fd, 0, fstatSync(fd).size)];
    const order = top.map((b) => b.type);
    const moov = top.filter((b) => b.type === "moov");
    return {
      moovFirst: moov.length > 0 && order.indexOf("moov") < order.indexOf("mdat"),
      editLists: children(children(children(moov, "trak"), "edts"), "elst").length,
    };
  } finally {
    closeSync(fd);
  }
}
