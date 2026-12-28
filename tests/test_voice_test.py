import io
import sys
import unittest
import wave
from pathlib import Path
from unittest.mock import patch

from streamlit.testing.v1 import AppTest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from satquery.voice_test import KERALA_PROMPT, decode, place_matches, word_errors


def recording(rate=16000):
    data = io.BytesIO()
    with wave.open(data, "wb") as wav:
        wav.setparams((1, 2, rate, 0, "NONE", ""))
        wav.writeframes(bytes(32000))
    return data.getvalue()


class VoiceTests(unittest.TestCase):
    @patch("satquery.voice_test.benchmark")
    def test_gpu_single_pass(self, benchmark):
        benchmark.return_value = dict(text="Kochi", language="en", seconds=1, inference=1,
            cached=False, load=1, baseline=10, ram=20, cpu=30, peak=50, device="cuda:0", vram=100)
        with patch.object(Path, "is_file", autospec=True, side_effect=mock_file_check), \
                patch("torch.cuda.is_available", return_value=True), \
                patch("torch.cuda.get_device_name", return_value="Test GPU"):
            app = AppTest.from_file(ROOT / "pages/1_Voice_test.py").run()
            app.radio[0].set_value("Turbo · Multilingual").run()
            app.radio[1].set_value("NVIDIA GPU").run()
            app.checkbox[0].check().run()
            app.get("audio_input")[0].upload("test.wav", recording()).run()
            app.button[0].click().run()
            self.assertFalse(app.exception)
            benchmark.assert_called_once()
            self.assertEqual(benchmark.call_args.kwargs, {"language": None, "device": "cuda"})
            app.radio[1].set_value("CPU").run()
            self.assertFalse(app.metric)
            self.assertFalse(app.button[0].disabled)

    def test_place_mentions(self):
        self.assertEqual(place_matches("KOCHI, Kochi and Alappuzha", "kochi, Alappuzha and Aluva"),
                         (2, 3, ["Kochi"], ["Aluva"]))
        self.assertEqual(place_matches("Kochi Aluva", "Aluva Kochi")[0], 1)
        self.assertEqual(place_matches("Hello", "Kochi"), (0, 0, [], ["Kochi"]))

    def test_word_errors(self):
        self.assertEqual(word_errors("കേരളം കൊച്ചി", "കേരളം"), (1, 2))
        self.assertEqual(word_errors("Hello, Kochi!", "hello kochi"), (0, 2))
        self.assertEqual(word_errors("in Kochi", "in old Delhi"), (2, 2))
        self.assertEqual(word_errors("hello", ""), (1, 1))
        self.assertEqual(word_errors("", "hello"), (1, 0))

    def test_audio_limits(self):
        self.assertEqual(len(decode(recording())), 16000)
        with self.assertRaises(ValueError):
            decode(recording(8000))
        with self.assertRaises(ValueError):
            decode(bytes(2_000_001))

    @patch("satquery.voice_test.benchmark")
    def test_switch_model_preserves_audio(self, benchmark):
        benchmark.return_value = dict(text="കൊച്ചി", language="ml", seconds=1, inference=1,
            cached=False, load=1, baseline=10, ram=20, cpu=30, peak=50)
        with patch.object(Path, "is_file", autospec=True, side_effect=mock_file_check):
            app = AppTest.from_file(ROOT / "pages/1_Voice_test.py").run()
            app.get("audio_input")[0].upload("test.wav", recording()).run()
            app.radio[0].set_value("Base · Multilingual").run()
            app.selectbox[0].select("Malayalam").run()
            app.text_area[0].set_value("കൊച്ചി").run()
            app.button[0].click().run()
            self.assertFalse(app.exception)
            self.assertEqual(app.metric[0].value, "0.0%")
            self.assertEqual(benchmark.call_args.args[1].name, "base.pt")
            self.assertEqual(benchmark.call_args.kwargs["language"], "ml")
            app.selectbox[0].select("Auto detect").run()
            self.assertFalse(app.metric)
            self.assertFalse(app.button[0].disabled)
            app.radio[0].set_value("Turbo · Multilingual").run()
            app.button[0].click().run()
            self.assertFalse(app.exception)
            self.assertEqual(benchmark.call_args.args[1].name, "large-v3-turbo.pt")
            self.assertIsNone(benchmark.call_args.kwargs["language"])

    @patch("satquery.voice_test.benchmark")
    def test_record_score_clear(self, benchmark):
        benchmark.return_value = dict(text="hello", seconds=1, inference=1, cached=False,
            load=1, baseline=10, ram=20, cpu=30, peak=50)
        with patch.object(Path, "is_file", autospec=True, side_effect=mock_file_check):
            app = AppTest.from_file(ROOT / "pages/1_Voice_test.py").run()
            self.assertTrue(app.button[0].disabled)
            app.get("audio_input")[0].upload("test.wav", recording()).run()
            app.button[0].click().run()
            app.text_area[0].set_value("Hello!").run()
            self.assertEqual(app.metric[1].value, "0.0%")
            self.assertEqual(benchmark.call_count, 2)
            plain, hinted = benchmark.call_args_list
            self.assertIs(plain.args[0], hinted.args[0])
            self.assertEqual(plain.kwargs, {})
            self.assertEqual(hinted.kwargs, {"prompt": KERALA_PROMPT})
            app.button[1].click().run()
            self.assertFalse(app.exception)
            self.assertFalse(app.metric)
            self.assertTrue(app.button[0].disabled)


original_is_file = Path.is_file


def mock_file_check(path):
    return path.name in {"small.en.pt", "base.pt", "large-v3-turbo.pt"} or original_is_file(path)
