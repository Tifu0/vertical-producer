import { ffmpeg } from "../ffmpeg.js";
import { type Check, check } from "./check.js";

export type Range = { start: number; end: number };

const BLACK_SEC = 0.3;
const FROZEN_SEC = 2.5;
const SILENCE_WARN_SEC = 0.7;
const SILENCE_SEC = 1.2;

function ranges(log: string, name: "black" | "freeze" | "silence", duration: number): Range[] {
  const values = (edge: string) =>
    [...log.matchAll(new RegExp(`${name}_${edge}: ?(-?[\\d.]+)`, "g"))].map((m) => Number(m[1]));
  const ends = values("end");
  // If it lasts until the final frame, FFmpeg does not write the end.
  return values("start").map((start, i) => ({ start: Math.max(0, start), end: ends[i] ?? duration }));
}

/** Removes from each range the part that falls in scenes where the picture may stay still. */
const outside = (found: Range[], allowed: readonly Range[]) =>
  allowed.reduce<Range[]>(
    (rest, a) =>
      rest.flatMap((r) => [
        { start: r.start, end: Math.min(r.end, Math.max(r.start, a.start)) },
        { start: Math.max(r.start, Math.min(r.end, a.end)), end: r.end },
      ]),
    found,
  );

function longest(found: readonly Range[]): { length: number; at: number | null } {
  const [top] = [...found].sort((a, b) => b.end - b.start - (a.end - a.start));
  return top
    ? { length: Math.round((top.end - top.start) * 1000) / 1000, at: top.start }
    : { length: 0, at: null };
}

export function frameChecks(file: string, duration: number, staticRanges: readonly Range[]): Check[] {
  const log = ffmpeg([
    ...["-i", file, "-vf", `blackdetect=d=${BLACK_SEC},freezedetect=d=${FROZEN_SEC}`],
    ...["-af", `silencedetect=n=-45dB:d=${SILENCE_WARN_SEC}`, "-f", "null", "-"],
  ]);
  const black = longest(ranges(log, "black", duration));
  const frozen = longest(outside(ranges(log, "freeze", duration), staticRanges));
  const silence = longest(ranges(log, "silence", duration));
  const silenceCheck = check("silence", silence.length < SILENCE_SEC, {
    measured: silence.length,
    expected: `< ${SILENCE_SEC} s`,
    at: silence.at,
  });
  return [
    check("black_frames", black.length < BLACK_SEC, {
      measured: black.length,
      expected: `< ${BLACK_SEC} s`,
      at: black.at,
    }),
    check("frozen_frames", frozen.length < FROZEN_SEC, {
      measured: frozen.length,
      expected: `< ${FROZEN_SEC} s`,
      at: frozen.at,
    }),
    silenceCheck.status === "pass" && silence.length >= SILENCE_WARN_SEC
      ? { ...silenceCheck, status: "warn" }
      : silenceCheck,
  ];
}
