import json
import math
import struct
import subprocess
import sys
import wave
from types import SimpleNamespace

import pytest
from vs_media import transcribe


@pytest.fixture
def tone(tmp_path):
    path = tmp_path / "tono.wav"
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


def test_decode_remuestrea_a_16_khz(tone):
    audio = transcribe.decode(tone)
    assert audio.dtype.name == "float32"
    assert audio.shape == (16000,)
    assert 0.2 < audio.max() < 0.3


def test_decode_avisa_si_el_archivo_no_vale(tmp_path):
    with pytest.raises(subprocess.CalledProcessError):
        transcribe.decode(tmp_path / "no-existe.wav")


def test_devuelve_texto_y_tiempos_por_palabra(tone):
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
        "speech": True,
    }
    assert model.options["language"] == "es"
    assert model.options["word_timestamps"] is True


def test_silencio_da_una_lista_vacia(tone):
    assert transcribe.transcribe(FakeModel([]), tone, "en") == {"text": "", "words": [], "speech": False}


def test_texto_inventado_sobre_musica_no_cuenta_como_voz(tone):
    made_up = SimpleNamespace(avg_logprob=-0.7, text=" Subtítulos de Amara.org", words=[])
    assert transcribe.transcribe(FakeModel([made_up]), tone, "es")["speech"] is False


def test_known_whisper_credits_are_not_speech_even_when_confident(tone):
    credit = SimpleNamespace(
        avg_logprob=-0.3, text=" Subtítulos realizados por la comunidad de Amara.org", words=[]
    )
    assert transcribe.transcribe(FakeModel([credit]), tone, "es")["speech"] is False


def test_main_escribe_json(tone, monkeypatch, capsys):
    model = FakeModel([SimpleNamespace(avg_logprob=-0.3, text=" Sí.", words=[word(" Sí.", 0, 1)])])
    monkeypatch.setattr(transcribe, "load_model", lambda _: model)
    transcribe.main([str(tone), "--lang", "es", "--models", "m"])
    assert json.loads(capsys.readouterr().out)["text"] == "Sí."


def test_faster_whisper_se_carga_sin_pyav():
    code = (
        "from vs_media.transcribe import whisper_class; whisper_class(); "
        "import av; assert not hasattr(av, 'open')"
    )
    subprocess.run([sys.executable, "-c", code], check=True, cwd="python")
