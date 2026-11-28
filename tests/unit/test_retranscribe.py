"""Re-transcribing a meeting: another speech model for that meeting only, names carried over, summary redone."""
from __future__ import annotations

import numpy as np
from fastapi.testclient import TestClient
from service.config import Settings
from service.main import create_app
from service.meetings.service import wav_header

from tests.support.meeting_audio import ScriptedSegmentsSTT

LINES = [(0.0, 2.0, "Good morning everyone."), (2.2, 4.0, "Morning, let's start."), (4.2, 6.0, "First the budget.")]


def test_retranscribe_with_another_model_keeps_names(tmp_path) -> None:  # type: ignore[no-untyped-def]
    s = Settings(pip_db_path=str(tmp_path / "t.db"), pip_transport="none", pip_use_keyring=False,
                 pip_stt_preload=False, pip_weather=False, pip_prefs_path=str(tmp_path / "prefs.json"))
    with TestClient(create_app(s)) as c:
        ms = c.app.state.services.meetings  # type: ignore[attr-defined]
        usual = ScriptedSegmentsSTT(LINES)
        usual.model_name = "parakeet-tdt-0.6b-v3"  # type: ignore[attr-defined]
        ms.stt = usual
        pcm = (np.random.default_rng(2).normal(0, 2000, 16000 * 7)).astype("<i2").tobytes()
        mid = c.post("/api/v1/meetings/import?filename=a.wav&title=Sync", content=wav_header(len(pcm)) + pcm).json()["id"]
        assert ms.wait_idle(30)
        m = c.get(f"/api/v1/meetings/{mid}").json()
        first = m["speakers"][0]["key"]
        c.put(f"/api/v1/meetings/{mid}/speakers/{first}", json={"name": "Ana", "remember": False})

        made: list[str] = []

        def make(name: str):  # type: ignore[no-untyped-def]
            made.append(name)
            other = ScriptedSegmentsSTT([(a, b, t.upper()) for a, b, t in LINES])
            other.model_name = name  # type: ignore[attr-defined]
            return other
        ms._make_stt = make  # type: ignore[method-assign]
        assert c.post(f"/api/v1/meetings/{mid}/retranscribe", json={"model": "nope"}).status_code == 422
        r = c.post(f"/api/v1/meetings/{mid}/retranscribe", json={"model": "large-v3-turbo"}).json()
        assert r["queued"] and r["model"] == "large-v3-turbo"
        assert ms.wait_idle(30)
        m = c.get(f"/api/v1/meetings/{mid}").json()
        assert m["status"] == "READY" and m["segments"][0]["text"] == "GOOD MORNING EVERYONE."
        assert m["speech_model"] == "large-v3-turbo" and made == ["large-v3-turbo"]
        assert "Ana" in [sp["name"] for sp in m["speakers"]]  # the name the user gave survived
        assert ms.stt is usual  # the next meeting uses the usual model again
        models = c.get("/api/v1/meetings/speech-models").json()
        assert models["models"][0]["id"] == "parakeet-tdt-0.6b-v3"
