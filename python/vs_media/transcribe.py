"""Transcribe an audio file and time every word: python -m vs_media.transcribe <audio> --lang es."""

import argparse
import json
import subprocess
import sys
from collections.abc import Sequence
from pathlib import Path
from types import ModuleType
from typing import Any

import numpy as np

MODEL = "small"
SAMPLE_RATE = 16_000
# Whisper invents text over music, but with less confidence than over a real voice. Measured in S1-10
# with MODEL: the best track without a voice gives -0.70 and the worst mix with one, -0.62.
SPEECH_LOGPROB = -0.66
# Subtitle credits Whisper learned from its training data and repeats over plain music, sometimes confidently.
MADE_UP_CREDIT = "amara.org"
# Whisper skips whole sentences of long recordings. Measured in S2-03: 5 of 111. All of them left more than
# this without a word, and no pause between words did.
SKIPPED_SEC = 1.5
MARGIN_SEC = 0.2
PAD_MS = 50
# Voice separated by less than this is one stretch when looking for skipped sentences.
JOIN_SEC = 0.4
JOIN_PAD_SEC = 0.1
# Silero can hear 22 s of speech with half-second pauses as a single stretch. Inside it, sound this far below
# the usual level of the voice is a pause. Measured in S2-09 on a real video: 20 finds every pause of 0.4 s
# without splitting a word, and 25 misses one. With music underneath the level never drops: nothing is found.
QUIET_DB = 20
QUIET_SEC = 0.2
FRAME_SEC = 0.01
TOLERANCE_SEC = 0.1

Word = dict[str, Any]
Span = tuple[float, float]


def whisper_class() -> Any:
    """Load faster-whisper without PyAV: it is imported at startup but only used when given a file."""
    sys.modules.setdefault("av", ModuleType("av"))
    from faster_whisper import WhisperModel  # noqa: PLC0415

    return WhisperModel


def load_model(models: Path) -> Any:
    """Load the model on the CPU: the GPU stays free for voice and music."""
    return whisper_class()(MODEL, device="cpu", compute_type="int8", download_root=str(models))


def decode(audio: Path) -> np.ndarray:
    """Decode with the system FFmpeg to the format Whisper expects."""
    command = ["ffmpeg", "-v", "error", "-nostdin", "-protocol_whitelist", "file,pipe", "-i", str(audio)]
    command += ["-map", "0:a:0", "-ac", "1", "-ar", str(SAMPLE_RATE), "-f", "f32le", "pipe:1"]
    pcm = subprocess.run(command, check=True, stdout=subprocess.PIPE).stdout  # noqa: S603
    return np.frombuffer(pcm, dtype=np.float32)


def speech_spans(audio: np.ndarray) -> list[Span]:
    """Seconds in which there is a voice, according to the Silero detector that comes with faster-whisper.

    Pauses of 0.2 s already count: with only the long ones, words after a short one came 0.5 s early.
    """
    whisper_class()
    from faster_whisper.vad import VadOptions, get_speech_timestamps  # noqa: PLC0415

    options = VadOptions(min_silence_duration_ms=200, speech_pad_ms=PAD_MS)
    found = get_speech_timestamps(audio, options)
    return [(span["start"] / SAMPLE_RATE, span["end"] / SAMPLE_RATE) for span in found]


def without_quiet(audio: np.ndarray, spans: list[Span]) -> list[Span]:
    """Take out of the stretches of voice the pauses that only the level shows."""
    size = int(SAMPLE_RATE * FRAME_SEC)
    pad, least = PAD_MS / 1000, round(QUIET_SEC / FRAME_SEC)
    pieces: list[Span] = []
    for start, end in spans:
        first = int(start * SAMPLE_RATE)
        count = (int(end * SAMPLE_RATE) - first) // size
        frames = audio[first : first + count * size].reshape(count, size)
        level = 10 * np.log10(np.mean(frames.astype(np.float64) ** 2, axis=1) + 1e-12)
        quiet = level < np.percentile(level, 90) - QUIET_DB if count else np.zeros(0, dtype=bool)
        edges = np.flatnonzero(np.diff(np.concatenate([[False], quiet, [False]]).astype(int)))
        reached = start
        for low, high in edges.reshape(-1, 2):
            if high - low < least:
                continue
            if low > 0:
                pieces.append((reached, start + low * FRAME_SEC + pad))
            reached = end if high == count else start + high * FRAME_SEC - pad
        if reached < end:
            pieces.append((reached, end))
    return pieces


def listen(model: Any, audio: np.ndarray, language: str, offset: float = 0) -> tuple[list[Any], list[Word]]:
    """Return the segments and their words, with the spaces Whisper gives them."""
    segments, _ = model.transcribe(
        audio,
        language=language,
        word_timestamps=True,
        condition_on_previous_text=False,
    )
    found = list(segments)
    words = [
        {"word": w.word, "start": float(w.start) + offset, "end": float(w.end) + offset}
        for s in found
        for w in s.words
    ]
    return found, words


def joined(spans: list[Span]) -> list[Span]:
    """Join the voice across short pauses."""
    stretches: list[Span] = []
    for start, end in spans:
        if stretches and start - stretches[-1][1] < JOIN_SEC:
            stretches[-1] = (stretches[-1][0], end)
        else:
            stretches.append((start, end))
    return [(max(0, start - JOIN_PAD_SEC), end + JOIN_PAD_SEC) for start, end in stretches]


def fit_to_voice(words: list[Word], spans: list[Span]) -> list[Word]:
    """Whisper stretches words over the pauses next to them: take off the part where nobody speaks."""
    settled = []
    for w in words:
        shared = {span: min(span[1], w["end"]) - max(span[0], w["start"]) for span in spans}
        heard = [span for span in spans if shared[span] > 0]
        # The last one, because what is stretched is almost always the start of a sentence, unless it is
        # only touched.
        clear = [span for span in heard if shared[span] > TOLERANCE_SEC] or heard
        start, end = clear[-1] if clear else (w["start"], w["end"])
        settled.append({**w, "start": max(w["start"], start), "end": min(w["end"], end)})
    return settled


def skipped(words: list[Word], spans: list[Span]) -> list[Span]:
    """Stretches of voice without words."""
    gaps = []
    for start, end in spans:
        reached = start
        for w in words:
            if w["end"] <= start or w["start"] >= end:
                continue
            gaps.append((reached, w["start"]))
            reached = max(reached, w["end"])
        gaps.append((reached, end))
    return [(start, end) for start, end in gaps if end - start > SKIPPED_SEC]


def transcribe(model: Any, audio: Path, language: str) -> dict[str, Any]:
    """Return the text, the words with their start and end in seconds, and if it sounds like real speech."""
    samples = decode(audio)
    found, words = listen(model, samples, language)
    spans = speech_spans(samples)
    voice = without_quiet(samples, spans)
    words = fit_to_voice(words, voice)
    for start, end in skipped(words, joined(spans)):
        first = max(0, start - MARGIN_SEC)
        piece = samples[int(first * SAMPLE_RATE) : int((end + MARGIN_SEC) * SAMPLE_RATE)]
        _, again = listen(model, piece, language, first)
        words += [
            w for w in again if start - TOLERANCE_SEC <= (w["start"] + w["end"]) / 2 <= end + TOLERANCE_SEC
        ]
    words.sort(key=lambda w: w["start"])
    return {
        "text": "".join(w["word"] for w in words).strip(),
        "words": [
            {"word": w["word"].strip(), "start": round(w["start"], 3), "end": round(w["end"], 3)}
            for w in words
        ],
        "voice": [{"start": round(start, 3), "end": round(end, 3)} for start, end in voice],
        "speech": any(s.avg_logprob > SPEECH_LOGPROB and MADE_UP_CREDIT not in s.text.lower() for s in found),
    }


def serve(models: Path) -> None:
    """Keep the model loaded and answer one JSONL request per line on stdin."""
    model = load_model(models)
    for raw in sys.stdin:
        line = raw.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
            lang = req["lang"]
            if lang not in ("es", "en"):
                msg = f"unsupported lang: {lang}"
                raise ValueError(msg)  # noqa: TRY301
            result = transcribe(model, Path(req["audio"]), lang)
            print(json.dumps({"ok": True, "result": result}), flush=True)
        except (OSError, ValueError, KeyError, TypeError, subprocess.CalledProcessError) as exc:
            print(json.dumps({"ok": False, "error": str(exc)}), flush=True)


def main(argv: Sequence[str] | None = None) -> None:
    """Write the result as JSON to standard output."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("audio", nargs="?", type=Path)
    parser.add_argument("--lang", choices=["es", "en"])
    parser.add_argument("--models", type=Path, required=True)
    parser.add_argument("--serve", action="store_true")
    args = parser.parse_args(argv)
    if args.serve:
        serve(args.models)
        return
    if args.audio is None or args.lang is None:
        parser.error("audio and --lang are required unless --serve is set")
    result = transcribe(load_model(args.models), args.audio, args.lang)
    # ASCII: on Windows the output is not always UTF-8.
    print(json.dumps(result))


if __name__ == "__main__":
    main()
