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


def transcribe(model: Any, audio: Path, language: str) -> dict[str, Any]:
    """Return the text, the words with their start and end in seconds, and if it sounds like real speech."""
    segments, _ = model.transcribe(
        decode(audio),
        language=language,
        word_timestamps=True,
        condition_on_previous_text=False,
    )
    found = list(segments)
    return {
        "text": " ".join(s.text.strip() for s in found),
        "words": [
            {"word": w.word.strip(), "start": round(w.start, 3), "end": round(w.end, 3)}
            for s in found
            for w in s.words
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
