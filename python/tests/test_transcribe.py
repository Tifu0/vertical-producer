import io
import json
import math
import struct
import subprocess
import sys
import wave
from types import SimpleNamespace

import numpy as np
import pytest
from vs_media import transcribe


@pytest.fixture
def tone(tmp_path):
    path = tmp_path / "tone.wav"
    with wave.open(str(path), "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(48000)
        out.writeframes(
            b"".join(struct.pack("<h", int(8000 * math.sin(i / 20))) for i in range(48000)),
        )
    return path


class FakeModel:
    def __init__(self, segments):
        self.segments = segments

    def transcribe(self, audio, **options):
        self.audio, self.options = audio, options
        return iter(self.segments), None


def word(text, start, end):
    return SimpleNamespace(word=text, start=start, end=end)


def test_decode_resamples_to_16_khz(tone):
    audio = transcribe.decode(tone)
    assert audio.dtype.name == "float32"
    assert audio.shape == (16000,)
    assert 0.2 < audio.max() < 0.3


def test_decode_reports_an_invalid_file(tmp_path):
    with pytest.raises(subprocess.CalledProcessError):
        transcribe.decode(tmp_path / "missing.wav")


def test_returns_text_and_word_timings(tone):
    model = FakeModel(
        [
            SimpleNamespace(
                avg_logprob=-0.3,
                text=" Hola, Germán.",
                words=[word(" Hola,", 0.123456, 0.5), word(" Germán.", 0.5, 1)],
            ),
            SimpleNamespace(avg_logprob=-0.9, text=" Adiós.", words=[word(" Adiós.", 1, 1.4)]),
        ],
    )
    result = transcribe.transcribe(model, tone, "es")
    assert result == {
        "text": "Hola, Germán. Adiós.",
        "words": [
            {"word": "Hola,", "start": 0.123, "end": 0.5},
            {"word": "Germán.", "start": 0.5, "end": 1},
            {"word": "Adiós.", "start": 1, "end": 1.4},
        ],
        "voice": [],
        "speech": True,
    }
    assert model.options["language"] == "es"
    assert model.options["word_timestamps"] is True


def word_dict(text, start, end):
    return {"word": text, "start": start, "end": end}


class ForgetfulModel:
    """Skips the sentence of seconds 4 to 7 when it hears everything, and hears it on its own."""

    def __init__(self):
        self.heard = []

    def transcribe(self, audio, **_):
        self.heard.append(len(audio) / transcribe.SAMPLE_RATE)
        whole = [word(" Uno.", 0.2, 3.8), word(" tres.", 5.5, 9)]
        alone = [word(" uno", 0, 0.05), word(" dos", 0.5, 2.8)]
        words = whole if len(self.heard) == 1 else alone
        return iter([SimpleNamespace(avg_logprob=-0.3, text="", words=words)]), None


def test_a_skipped_sentence_is_listened_to_again(monkeypatch):
    monkeypatch.setattr(transcribe, "decode", lambda _: np.zeros(160_000, dtype=np.float32))
    monkeypatch.setattr(transcribe, "speech_spans", lambda _: [(0, 3.8), (4, 7), (8, 9)])
    model = ForgetfulModel()
    result = transcribe.transcribe(model, "audio", "es")
    assert model.heard == pytest.approx([10, 3.7], abs=0.001)
    assert result["words"] == [
        {"word": "Uno.", "start": 0.2, "end": 3.8},
        {"word": "dos", "start": 4.1, "end": 6.4},
        # It started in the pause: it is moved to where the voice is heard.
        {"word": "tres.", "start": 8, "end": 9},
    ]
    assert result["text"] == "Uno. dos tres."


def test_words_do_not_reach_into_a_pause():
    words = [word_dict("la", 1, 2.9), word_dict("beca", 3, 4.2), word_dict("me", 4.2, 4.4)]
    settled = transcribe.fit_to_voice(words, [(0.9, 2.2), (3.4, 5)])
    assert [(w["start"], w["end"]) for w in settled] == [(1, 2.2), (3.4, 4.2), (4.2, 4.4)]


def test_a_word_heard_where_there_is_no_voice_keeps_its_time():
    quiet = [word_dict("eh", 2.5, 2.8)]
    assert transcribe.fit_to_voice(quiet, [(0, 2), (3, 4)]) == quiet


def test_short_silences_do_not_hide_a_skipped_sentence():
    # Two seconds of voice in short bursts are still one stretch.
    spans = [(1, 1.8), (2.1, 3)]
    assert transcribe.skipped([], transcribe.joined(spans)) == [pytest.approx((0.9, 3.1))]


def test_a_pause_that_only_the_level_shows_splits_the_voice():
    rate = transcribe.SAMPLE_RATE
    voice = np.sin(np.arange(4 * rate) / 5).astype(np.float32) * 0.3
    voice[2 * rate : int(2.5 * rate)] *= 0.01
    # The detector ends the stretch late.
    voice[int(3.7 * rate) :] *= 0.01
    # Shorter than a pause: the closure of a consonant.
    voice[3 * rate : int(3.1 * rate)] *= 0.01
    pieces = transcribe.without_quiet(voice, [(0.5, 4)])
    assert pieces == [pytest.approx((0.5, 2.05)), pytest.approx((2.45, 3.75))]


def test_the_voice_detector_finds_nothing_in_a_tone(tone):
    assert transcribe.speech_spans(transcribe.decode(tone)) == []


def test_silence_gives_an_empty_list(tone):
    nothing = {"text": "", "words": [], "voice": [], "speech": False}
    assert transcribe.transcribe(FakeModel([]), tone, "en") == nothing


def test_text_invented_over_music_does_not_count_as_speech(tone):
    made_up = SimpleNamespace(avg_logprob=-0.7, text=" Subtítulos de Amara.org", words=[])
    assert transcribe.transcribe(FakeModel([made_up]), tone, "es")["speech"] is False


def test_known_whisper_credits_are_not_speech_even_when_confident(tone):
    credit = SimpleNamespace(
        avg_logprob=-0.3, text=" Subtítulos realizados por la comunidad de Amara.org", words=[]
    )
    assert transcribe.transcribe(FakeModel([credit]), tone, "es")["speech"] is False


def test_main_writes_json(tone, monkeypatch, capsys):
    model = FakeModel([SimpleNamespace(avg_logprob=-0.3, text=" Sí.", words=[word(" Sí.", 0, 1)])])
    monkeypatch.setattr(transcribe, "load_model", lambda _: model)
    transcribe.main([str(tone), "--lang", "es", "--models", "m"])
    assert json.loads(capsys.readouterr().out)["text"] == "Sí."


def test_serve_loads_model_once_for_multiple_requests(tone, monkeypatch, capsys):
    loads = []

    def fake_load(_):
        loads.append(1)
        return FakeModel([SimpleNamespace(avg_logprob=-0.3, text=" Sí.", words=[word(" Sí.", 0, 1)])])

    monkeypatch.setattr(transcribe, "load_model", fake_load)
    payload = "\n".join(
        [
            json.dumps({"audio": str(tone), "lang": "es"}),
            json.dumps({"audio": str(tone.parent / "missing.wav"), "lang": "en"}),
            json.dumps({"audio": str(tone), "lang": "en"}),
        ]
    )
    monkeypatch.setattr(sys, "stdin", io.StringIO(f"{payload}\n"))
    transcribe.main(["--models", "m", "--serve"])
    lines = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    assert len(loads) == 1
    assert lines[0]["ok"] is True
    assert lines[0]["result"]["text"] == "Sí."
    assert lines[1]["ok"] is False
    assert lines[2]["ok"] is True


def test_faster_whisper_loads_without_pyav():
    code = (
        "from vs_media.transcribe import whisper_class; whisper_class(); "
        "import av; assert not hasattr(av, 'open')"
    )
    subprocess.run([sys.executable, "-c", code], check=True, cwd="python")
