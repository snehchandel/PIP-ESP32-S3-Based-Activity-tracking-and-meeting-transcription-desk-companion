"""Settings > Meetings: where recordings go (and moving the old ones), PIP-only UI hidden until a board was seen,
and the meeting's notes used as context for its summary."""
from __future__ import annotations

import numpy as np
from fastapi.testclient import TestClient
from service.config import Settings
from service.main import create_app
from service.meetings.service import wav_header

from tests.support.fake_ollama import FakeOllama
from tests.support.meeting_audio import ScriptedSegmentsSTT


def _settings(tmp_path, **kw) -> Settings:  # type: ignore[no-untyped-def]
    return Settings(pip_db_path=str(tmp_path / "t.db"), pip_transport="none", pip_use_keyring=False, pip_stt_preload=False,
                    pip_weather=False, pip_prefs_path=str(tmp_path / "prefs.json"), **kw)


def _import(c: TestClient, name: str) -> str:
    pcm = (np.random.default_rng(3).normal(0, 2000, 16000 * 3)).astype("<i2").tobytes()
    return c.post(f"/api/v1/meetings/import?filename={name}.wav&title={name}", content=wav_header(len(pcm)) + pcm).json()["id"]


def test_recordings_go_to_the_chosen_folder_and_old_ones_can_move(tmp_path) -> None:  # type: ignore[no-untyped-def]
    with TestClient(create_app(_settings(tmp_path))) as c:
        ms = c.app.state.services.meetings  # type: ignore[attr-defined]
        ms.stt = ScriptedSegmentsSTT([(0.0, 1.0, "Hello.")])
        st = c.get("/api/v1/settings/meetings").json()
        assert st["recordings_dir"] == st["recordings_dir_default"] and not st["recordings_dir_custom"]
        old = _import(c, "before")
        assert ms.wait_idle(30)
        new_dir = tmp_path / "Meetings on D"
        st = c.put("/api/v1/settings/meetings", json={"recordings_dir": str(new_dir)}).json()
        assert st["recordings_dir"] == str(new_dir) and st["recordings_dir_custom"]
        after = _import(c, "after")
        assert ms.wait_idle(30)
        assert (new_dir / f"{after}.wav").exists() and not (new_dir / f"{old}.wav").exists()
        c.put("/api/v1/settings/meetings", json={"recordings_dir": str(new_dir), "move_existing": True})
        moved = c.get(f"/api/v1/meetings/{old}").json()
        assert (new_dir / f"{old}.wav").exists() and c.get(f"/api/v1/meetings/{old}/audio").status_code == 200
        assert moved["status"] == "READY"
        assert c.put("/api/v1/settings/meetings", json={"recordings_dir": "relative/path"}).status_code == 422
        st = c.put("/api/v1/settings/meetings", json={"recordings_dir": ""}).json()  # back to the default
        assert st["recordings_dir"] == st["recordings_dir_default"]
        assert c.post("/api/v1/settings/pick-folder").status_code == 501  # no desktop window in a test


def test_device_known_only_after_a_board_was_seen(tmp_path) -> None:  # type: ignore[no-untyped-def]
    s = _settings(tmp_path)
    with TestClient(create_app(s)) as c:
        assert c.get("/api/v1/health").json()["device_known"] is False
        c.app.state.services._on_link_up("USB_HARDWARE")  # type: ignore[attr-defined]
        assert c.get("/api/v1/health").json()["device_known"] is True
    with TestClient(create_app(s)) as c:  # remembered after a restart, even with PIP unplugged
        assert c.get("/api/v1/health").json()["device_known"] is True


def test_meeting_notes_are_context_for_the_summary(tmp_path) -> None:  # type: ignore[no-untyped-def]
    ollama = FakeOllama()
    with TestClient(create_app(_settings(tmp_path, pip_local_ai_url=ollama.url))) as c:
        ms = c.app.state.services.meetings  # type: ignore[attr-defined]
        ms.stt = ScriptedSegmentsSTT([(0.0, 1.0, "Let's review the budget.")])
        mid = _import(c, "budget")
        assert ms.wait_idle(30)
        c.patch(f"/api/v1/meetings/{mid}", json={"notes": "Weekly sync with the design agency about the Q3 budget."})
        n = len(ollama.chats)
        c.post(f"/api/v1/meetings/{mid}/summarize")
        assert ms.wait_idle(30)
        prompts = [str(ch["messages"]) for ch in ollama.chats[n:]]
        assert any("design agency" in p for p in prompts)
    ollama.close()
