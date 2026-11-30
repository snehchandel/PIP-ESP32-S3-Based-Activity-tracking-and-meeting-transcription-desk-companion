"""The commit/push hook that keeps personal data out of the public repository (tools/check_private.py)."""
from __future__ import annotations

import importlib.util
import json
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def _load(monkeypatch, data: Path):  # type: ignore[no-untyped-def]
    monkeypatch.setenv("PIP_DATA_DIR", str(data))
    spec = importlib.util.spec_from_file_location("check_private", ROOT / "tools" / "check_private.py")
    mod = importlib.util.module_from_spec(spec)  # type: ignore[arg-type]
    spec.loader.exec_module(mod)  # type: ignore[union-attr]
    return mod


def _data(tmp: Path) -> Path:
    c = sqlite3.connect(tmp / "pip.db")
    c.executescript("""
        create table meeting_speakers (meeting_id text, key text, name text, profile_id text);
        create table meeting_segments (meeting_id text, text text, raw_text text);
        create table tasks (title text, if_then_cue text);
        insert into meeting_speakers values ('m', 'S1', 'Oskar Lindqvist', null), ('m', 'S2', 'Speaker 02', null),
                                            ('m', 'S3', 'video', null);
        insert into meeting_segments values ('m', 'The rollout of the badge printers slips to March.', null);
        insert into tasks values ('Return the library books', null);
    """)
    c.commit()
    c.close()
    (tmp / "settings.json").write_text(json.dumps({
        "my_name": "Priya", "device_net": {"ssid": "Nebula-5G", "ip": "10.1.2.3"},
        "weather_location": {"name": "Ostrava", "latitude": 49.8209, "longitude": 18.2625}}))
    return tmp


def test_personal_data_on_a_line_is_found(tmp_path, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    p = _load(monkeypatch, _data(tmp_path)).Private()
    def hits(line: str) -> str:
        return " | ".join(p.problems(line))
    assert "Oskar" in hits("thanks to Oskar for the review") and "Lindqvist" in hits("# Lindqvist said so")
    assert "Priya" in hits("owner: Priya")                                        # the user's own name
    assert hits("a speaker named Speaker 02") == "" and hits("plays the video") == ""  # not people
    assert "meetings" in hits('"rollout of the badge printers slips to march"')     # 6 words said in a meeting
    assert "title" in hits("example: 'return the library books'")                  # a task title word for word
    assert "Nebula-5G" in hits("ssid = 'nebula-5g'") and "10.1.2.3" in hits("host 10.1.2.3:18422")
    assert "Ostrava" in hits("weather for Ostrava") and "49.82" in hits("lat=49.82")
    assert "e-mail" in hits("mail oskar.l@corp.example.io") and hits("noreply@anthropic.com") == ""  # private-ok: made up
    assert "MAC" in hits("mac 24:6F:28:AA:01:02") and "key" in hits("KEY=sk-" + "a1" * 15)  # private-ok: made up
    assert hits("we met Oskar  # private-ok: fictional") == ""


def test_recordings_and_real_screenshots_are_refused(tmp_path, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    mod = _load(monkeypatch, _data(tmp_path))
    assert mod.PERSONAL_FILES.search("data/meetings/m.wav") and mod.PERSONAL_FILES.search("copy/pip.db")
    assert mod.IMAGES.search("docs/images/app/today.png")
    assert "docs/images/app/today.png".startswith(mod.SIM_IMAGES) is False
    assert "artifacts/rlcd/raw/idle.png".startswith(mod.SIM_IMAGES)
