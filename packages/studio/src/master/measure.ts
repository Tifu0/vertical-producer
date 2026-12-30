import { closeSync, fstatSync, openSync, readSync } from "node:fs";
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

/** Segunda pasada: normaliza con lo medido en la primera. */
export function loudnormFilter(file: string): string {
  const m = measureLoudness(file);
  if (!Number.isFinite(m.lufs)) throw new Error("el audio está en silencio y no se puede normalizar");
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
    // ISO 14496-12: 1 indica tamaño de 64 bits a continuación; 0, hasta el final del archivo.
    const headerSize = short === 1 ? 16 : 8;
    const size = short === 1 ? Number(header.readBigUInt64BE(8)) : short === 0 ? to - at : short;
    if (size < headerSize || at + size > to) throw new Error(`MP4 dañado en el byte ${at}`);
    yield { type: header.toString("latin1", 4, 8), start: at + headerSize, end: at + size };
    at += size;
  }
}

/** FFprobe no informa del orden de las cajas ni de las edit lists, así que se leen del archivo. */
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
