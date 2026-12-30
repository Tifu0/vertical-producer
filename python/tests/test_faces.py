import hashlib
import json
import subprocess

import numpy as np
import pytest
from vs_media import faces


class FakeSession:
    """Answers with one confident face in the cell (row 10, column 20) of the stride 8 grid."""

    def __init__(self, score=0.9):
        self.score = score

    def run(self, names, inputs):
        self.input = inputs["input"]
        out = []
        for name in names:
            kind, stride = name.split("_")
            cells = (faces.SIZE // int(stride)) ** 2
            array = np.zeros((1, cells, 4 if kind == "bbox" else 1), dtype=np.float32)
            if stride == "8":
                cell = 10 * 80 + 20
                # Neighbouring cells see the same face: only one must remain.
                array[0, cell : cell + 2] = [0, 0, 2, 2] if kind == "bbox" else self.score
            out.append(array)
        return out


@pytest.fixture
def clip(tmp_path):
    path = tmp_path / "clip.mp4"
    source = ["-f", "lavfi", "-i", "color=blue:s=1280x720:r=30", "-t", "2"]
    command = ["ffmpeg", "-v", "error", *source, str(path)]
    subprocess.run(command, check=True)
    return path


def test_returns_boxes_in_pixels_of_the_original(clip):
    session = FakeSession()
    samples = faces.detect(session, clip, 1280, 720)
    assert [s["at"] for s in samples] == [0.0, 0.5, 1.0, 1.5]
    (face,) = samples[0]["faces"]
    # Centre (160, 80) and side 8·e² in the 640 px square; the video is twice as big.
    side = 8 * np.exp(2) * 2
    assert face["w"] == pytest.approx(side, abs=1)
    assert face["x"] == pytest.approx(320 - side / 2, abs=1)
    assert face["y"] == pytest.approx(160 - side / 2, abs=1)
    assert face["score"] == pytest.approx(0.9, abs=0.01)


def test_the_model_receives_bgr_and_the_rest_of_the_square_is_black(clip):
    session = FakeSession()
    faces.detect(session, clip, 1280, 720)
    blue, _, red = session.input[0]
    assert blue[100, 100] > 200
    assert red[100, 100] < 50
    assert session.input[0][:, 360:].max() == 0


def test_a_doubtful_face_does_not_count(clip):
    assert all(s["faces"] == [] for s in faces.detect(FakeSession(score=0.4), clip, 1280, 720))


def test_the_model_is_downloaded_once_and_its_hash_is_checked(tmp_path, monkeypatch):
    origin = tmp_path / "origin.onnx"
    origin.write_bytes(b"weights")
    monkeypatch.setattr(faces, "MODEL_URL", origin.as_uri())
    with pytest.raises(ValueError, match="hash"):
        faces.model_file(tmp_path / "models")
    monkeypatch.setattr(faces, "MODEL_SHA256", hashlib.sha256(b"weights").hexdigest())
    path = faces.model_file(tmp_path / "models")
    origin.unlink()
    assert faces.model_file(tmp_path / "models") == path


def test_main_writes_json(clip, monkeypatch, capsys):
    monkeypatch.setattr(faces, "load_model", lambda _: FakeSession())
    faces.main([str(clip), "--width", "1280", "--height", "720", "--models", "m"])
    assert len(json.loads(capsys.readouterr().out)) == 4
