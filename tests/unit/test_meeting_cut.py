"""Cutting a recording that ran on after the meeting: audio and lines after the cut go, the summary is redone, the
cut-off audio is kept and can be put back."""
from __future__ import annotations

from pathlib import Path

import numpy as np
from fastapi.testclient import TestClient
from service.config import Settings
from service.main import create_app
from service.meetings.service import SR, cut_audio, cut_length, uncut_audio, wav_header

from tests.support.meeting_audio import ScriptedSegmentsSTT

LINES = [(0.0, 2.0, "Good morning everyone."), (2.2, 4.0, "Morning, let's start."), (4.2, 6.5, "First the budget."),
         (7.0, 9.0, "Someone else talking after the meeting.")]


def _pcm(seconds: float, seed: int = 2) -> bytes:
    return (np.random.default_rng(seed).normal(0, 2000, int(SR * seconds))).astype("<i2").tobytes()


def test_cut_audio_keeps_the_tail_and_puts_it_back(tmp_path: Path) -> None:
    pcm = _pcm(10)
    wav = tmp_path / "m.wav"
    wav.write_bytes(wav_header(len(pcm)) + pcm)
    tracks = tmp_path / "m.tracks.raw"
    stereo = _pcm(20, seed=3)  # 10 s of int16 stereo
    tracks.write_bytes(stereo)

    assert cut_audio(wav, 6.0) == 6.0
    assert wav.stat().st_size == 44 + 6 * SR * 2 and wav.read_bytes()[44:] == pcm[: 6 * SR * 2]
    assert tracks.stat().st_size == 6 * SR * 4
    assert cut_length(wav) == 4.0
    assert cut_audio(wav, 3.0) == 3.0  # a second cut: both cut-off parts are kept, in order
    assert cut_length(wav) == 7.0

    assert uncut_audio(wav) == 10.0
    assert wav.read_bytes() == wav_header(len(pcm)) + pcm  # byte for byte as recorded
    assert tracks.read_bytes() == stereo
    assert cut_length(wav) == 0.0 and not (tmp_path / "m.cut-tracks.raw").exists()


def test_cut_meeting_drops_later_lines_and_redoes_the_summary(tmp_path: Path) -> None:
    s = Settings(pip_db_path=str(tmp_path / "t.db"), pip_transport="none", pip_use_keyring=False,
                 pip_stt_preload=False, pip_weather=False, pip_prefs_path=str(tmp_path / "prefs.json"))
    with TestClient(create_app(s)) as c:
        ms = c.app.state.services.meetings  # type: ignore[attr-defined]
        ms.stt = ScriptedSegmentsSTT(LINES)
        pcm = _pcm(10)
        mid = c.post("/api/v1/meetings/import?filename=a.wav&title=Sync", content=wav_header(len(pcm)) + pcm).json()["id"]
        assert ms.wait_idle(30)
        m = c.get(f"/api/v1/meetings/{mid}").json()
        assert len(m["segments"]) == 4 and m["cut_s"] == 0
        keys = {sp["key"] for sp in m["speakers"]}
        c.put(f"/api/v1/meetings/{mid}/speakers/{m['segments'][0]['speaker_key']}", json={"name": "Ana", "remember": False})

        assert c.post(f"/api/v1/meetings/{mid}/cut", json={"at_s": 9.5}).status_code == 422  # past the end - 1 s
        assert c.post(f"/api/v1/meetings/{mid}/uncut").status_code == 422  # nothing cut yet
        summaries: list[str] = []
        ms._auto_summary = summaries.append  # type: ignore[method-assign]
        r = c.post(f"/api/v1/meetings/{mid}/cut", json={"at_s": 6.0}).json()
        assert r == {"queued": True, "at_s": 6.0, "cut_off_s": 4.0}
        assert ms.wait_idle(30)

        m = c.get(f"/api/v1/meetings/{mid}").json()
        assert m["status"] == "READY" and m["duration_s"] == 6.0 and m["cut_s"] == 4.0
        assert [x["text"] for x in m["segments"]] == [t for _, _, t in LINES[:3]]
        assert m["segments"][-1]["end_s"] == 6.0  # the line running over the cut ends there
        assert "Ana" in [sp["name"] for sp in m["speakers"]]  # names stay; no new transcription
        assert {sp["key"] for sp in m["speakers"]} <= keys
        assert summaries == [mid]
        assert c.get(f"/api/v1/meetings/{mid}/audio").content[44:] == pcm[: 6 * SR * 2]
        assert not c.get("/api/v1/meetings/search?q=Someone").json()["hits"]

        r = c.post(f"/api/v1/meetings/{mid}/uncut").json()
        assert r["queued"]
        assert ms.wait_idle(30)
        m = c.get(f"/api/v1/meetings/{mid}").json()
        assert m["duration_s"] == 10.0 and m["cut_s"] == 0 and len(m["segments"]) == 4
        assert "Ana" in [sp["name"] for sp in m["speakers"]]  # carried over by the re-transcription

        assert c.delete(f"/api/v1/meetings/{mid}").status_code == 200
        assert not list(Path(m["audio_path"]).parent.glob(f"{mid}*"))
