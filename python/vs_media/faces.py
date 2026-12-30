"""Locate the faces of a video twice per second: python -m vs_media.faces <video> --width 1920 --height 1080.

YuNet runs on onnxruntime, which already comes with faster-whisper. OpenCV is not installed: its package
bundles the FFmpeg libraries, which are LGPL.
"""

import argparse
import hashlib
import json
import subprocess
import urllib.request
from collections.abc import Iterator, Sequence
from pathlib import Path
from typing import Any

import numpy as np

# If the file at this address changes, its hash no longer matches and it is rejected.
MODEL_URL = (
    "https://media.githubusercontent.com/media/opencv/opencv_zoo/main"
    "/models/face_detection_yunet/face_detection_yunet_2023mar.onnx"
)
MODEL_SHA256 = "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4"
SIZE = 640
STRIDES = (8, 16, 32)
SAMPLES_PER_SECOND = 2
MIN_SCORE = 0.7
MAX_OVERLAP = 0.3


def model_file(models: Path) -> Path:
    """Download the model the first time and check it."""
    path = models / "face_detection_yunet_2023mar.onnx"
    if not path.exists():
        models.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(MODEL_URL) as response:  # noqa: S310
            data = response.read()
        if hashlib.sha256(data).hexdigest() != MODEL_SHA256:
            message = "the face model does not match its hash"
            raise ValueError(message)
        partial = path.with_suffix(".part")
        partial.write_bytes(data)
        partial.replace(path)
    return path


def load_model(models: Path) -> Any:
    """Load the model on the CPU."""
    import onnxruntime  # noqa: PLC0415

    return onnxruntime.InferenceSession(str(model_file(models)), providers=["CPUExecutionProvider"])


def frames(video: Path, width: int, height: int) -> Iterator[np.ndarray]:
    """Decode with the system FFmpeg to BGR images that fit in the model's square."""
    command = ["ffmpeg", "-v", "error", "-nostdin", "-protocol_whitelist", "file,pipe", "-i", str(video)]
    command += ["-map", "0:v:0", "-vf", f"fps={SAMPLES_PER_SECOND}:round=up,scale={width}:{height}"]
    command += ["-f", "rawvideo", "-pix_fmt", "bgr24", "pipe:1"]
    with subprocess.Popen(command, stdout=subprocess.PIPE) as process:  # noqa: S603
        size = width * height * 3
        while len(data := process.stdout.read(size)) == size:
            yield np.frombuffer(data, dtype=np.uint8).reshape(height, width, 3)
    if process.returncode != 0:
        raise subprocess.CalledProcessError(process.returncode, "ffmpeg")


def overlap(box: np.ndarray, others: np.ndarray) -> np.ndarray:
    """Shared area over total area between one box and the rest, as x, y, w, h."""
    corner = np.maximum(box[:2], others[:, :2])
    opposite = np.minimum(box[:2] + box[2:4], others[:, :2] + others[:, 2:4])
    shared = np.clip(opposite - corner, 0, None).prod(axis=1)
    return shared / (box[2:4].prod() + others[:, 2:4].prod(axis=1) - shared)


def find_faces(session: Any, image: np.ndarray) -> np.ndarray:
    """Rows of x, y, w, h, score in pixels of the model's square, the most confident first."""
    names = [f"{kind}_{stride}" for stride in STRIDES for kind in ("cls", "obj", "bbox")]
    tensor = image.transpose(2, 0, 1)[None].astype(np.float32)
    outputs = dict(zip(names, session.run(names, {"input": tensor}), strict=True))
    rows = []
    for stride in STRIDES:
        cells = SIZE // stride
        row, column = np.divmod(np.arange(cells * cells), cells)
        classes, objects = outputs[f"cls_{stride}"][0, :, 0], outputs[f"obj_{stride}"][0, :, 0]
        score = np.sqrt(np.clip(classes, 0, 1) * np.clip(objects, 0, 1))
        box = outputs[f"bbox_{stride}"][0]
        width, height = np.exp(box[:, 2]) * stride, np.exp(box[:, 3]) * stride
        x = (column + box[:, 0]) * stride - width / 2
        y = (row + box[:, 1]) * stride - height / 2
        rows.append(np.stack([x, y, width, height, score], axis=1)[score >= MIN_SCORE])
    left = np.concatenate(rows)
    left = left[np.argsort(-left[:, 4])]
    kept = []
    while len(left) > 0:
        kept.append(left[0])
        left = left[1:][overlap(left[0], left[1:]) < MAX_OVERLAP]
    return np.array(kept).reshape(-1, 5)


def detect(session: Any, video: Path, width: int, height: int) -> list[dict[str, Any]]:
    """Return the faces of each sample in pixels of the original video."""
    scale = SIZE / max(width, height)
    small_width, small_height = (max(2, round(side * scale)) for side in (width, height))
    samples = []
    for index, frame in enumerate(frames(video, small_width, small_height)):
        square = np.zeros((SIZE, SIZE, 3), dtype=np.uint8)
        square[:small_height, :small_width] = frame
        found = [
            {
                **{k: round(float(v) / scale) for k, v in zip("xywh", face[:4], strict=True)},
                "score": round(float(face[4]), 3),
            }
            for face in find_faces(session, square)
        ]
        samples.append({"at": index / SAMPLES_PER_SECOND, "faces": found})
    return samples


def main(argv: Sequence[str] | None = None) -> None:
    """Write the result as JSON to standard output."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("video", type=Path)
    parser.add_argument("--width", type=int, required=True)
    parser.add_argument("--height", type=int, required=True)
    parser.add_argument("--models", type=Path, required=True)
    args = parser.parse_args(argv)
    print(json.dumps(detect(load_model(args.models), args.video, args.width, args.height)))


if __name__ == "__main__":
    main()
