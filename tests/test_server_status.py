import importlib.util
import io
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from satquery.server import status


class StatusTests(unittest.TestCase):
    @unittest.skipUnless(importlib.util.find_spec("fastapi") and importlib.util.find_spec("httpx"),
                         "optional server requirements are absent")
    def test_api_routes(self):
        import asyncio
        import httpx
        from satquery.server.main import app

        async def exercise():
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),
                                         base_url="http://127.0.0.1") as client:
                self.assertEqual((await client.get("/api/health")).json(), {"status": "ok"})
                with patch("satquery.server.main.inspect_local", return_value={"database": "unreachable"}):
                    self.assertEqual((await client.get("/api/status")).json()["database"], "unreachable")
                self.assertEqual((await client.get("/api/status", headers={"host": "external.invalid"})).status_code, 400)

        asyncio.run(exercise())

    @patch.object(status, "build_opener")
    def test_local_inventory(self, factory):
        for payload, expected in [
            (b'{"models":[{"name":"qwen3.5:4b"}]}', "listed"),
            (b'{"models":[]}', "missing"),
            (b'{}', "invalid_response"),
            (b'bad', "invalid_response"),
        ]:
            with self.subTest(payload=payload):
                factory.return_value.open.return_value = io.BytesIO(payload)
                self.assertEqual(status.ollama_status(), expected)
                factory.return_value.open.assert_called_with(
                    "http://127.0.0.1:11434/api/tags", timeout=2)

    @patch.object(status, "build_opener")
    def test_timeout_does_not_hide_other_checks(self, factory):
        factory.return_value.open.side_effect = TimeoutError
        with patch.object(status, "database_status", return_value="connected"):
            result = status.inspect_local()
        self.assertEqual(result["database"], "connected")
        self.assertEqual(result["ollama"], "unreachable")
        self.assertIn("turbo_file", result)
