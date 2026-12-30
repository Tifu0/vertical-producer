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
    """Seconds in which there is a voice, according to the Silero detector that comes with faster-whisper."""
    whisper_class()
    from faster_whisper.vad import VadOptions, get_speech_timestamps  # noqa: PLC0415

    options = VadOptions(min_silence_duration_ms=500, speech_pad_ms=150)
    found = get_speech_timestamps(audio, options)
    return [(span["start"] / SAMPLE_RATE, span["end"] / SAMPLE_RATE) for span in found]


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


def start_with_voice(words: list[Word], spans: list[Span]) -> list[Word]:
    """Whisper stretches the first word back over the pause: it cannot start before the voice it ends in."""
    settled = []
    for w in words:
        voice = next((start for start, end in spans if start < w["end"] <= end + TOLERANCE_SEC), w["start"])
        settled.append({**w, "start": max(w["start"], voice)})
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
    words = start_with_voice(words, spans)
    for start, end in skipped(words, spans):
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
        "speech": any(s.avg_logprob > SPEECH_LOGPROB and MADE_UP_CREDIT not in s.text.lower() for s in found),
    }


def main(argv: Sequence[str] | None = None) -> None:
    """Write the result as JSON to standard output."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("audio", type=Path)
    parser.add_argument("--lang", choices=["es", "en"], required=True)
    parser.add_argument("--models", type=Path, required=True)
    args = parser.parse_args(argv)
    result = transcribe(load_model(args.models), args.audio, args.lang)
    # ASCII: on Windows the output is not always UTF-8.
    print(json.dumps(result))


if __name__ == "__main__":
    main()
