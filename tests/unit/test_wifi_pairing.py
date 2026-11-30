"""Pairing a PC with PIP over Wi-Fi with the code on PIP's screen (ADR-045): the frames, the crypto, the API."""
from __future__ import annotations

import os

import pytest
from fastapi.testclient import TestClient
from service.config import Settings
from service.device import pair as pairmod
from service.device.pair import PairError, normalize, pair
from service.main import create_app
from service.protocol import FrameType

from tests.support.pair_device import PairingPip

CODE = "ABCD-EFGH-JK23"


def test_codes_are_normalized_and_checked() -> None:
    assert normalize("abcd efgh jk23") == "ABCDEFGHJK23"
    for bad in ("ABCD-EFGH-JK2", "ABCD-EFGH-JK20", "IBCD-EFGH-JK23"):
        with pytest.raises(PairError):
            normalize(bad)


def test_pairing_gives_the_token_and_uses_all_four_frames() -> None:
    token = os.urandom(32)
    dev = PairingPip(CODE, token)
    got = pair("127.0.0.1", "abcd-efgh-jk23", port=dev.port)
    assert got.token == token and got.mac == "a0:b1:c2:d3:e4:f5"  # private-ok: made-up MAC
    assert dev.seen == [FrameType.PAIR_REQUEST, FrameType.PAIR_CONFIRM]  # + PAIR_CHALLENGE / PAIR_RESULT sent by PIP
    with pytest.raises(PairError, match="isn't showing a pairing code"):  # one pairing per code
        pair("127.0.0.1", CODE, port=dev.port)
    dev.close()


def test_a_wrong_code_is_caught_before_anything_is_sent() -> None:
    dev = PairingPip(CODE, os.urandom(32))
    with pytest.raises(PairError, match="doesn't match"):
        pair("127.0.0.1", "ZZZZ-EFGH-JK23", port=dev.port)
    assert FrameType.PAIR_CONFIRM not in dev.seen and dev.open  # PIP's tag gave it away: no confirmation was sent
    dev.close()


def test_api_pairs_and_stores_the_token(tmp_path, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    token = os.urandom(32)
    dev = PairingPip(CODE, token)
    real = pairmod.pair
    monkeypatch.setattr(pairmod, "pair", lambda host, code: real(host, code, port=dev.port))
    s = Settings(pip_db_path=str(tmp_path / "t.db"), pip_transport="none", pip_use_keyring=False, pip_stt_preload=False,
                 pip_weather=False, pip_prefs_path=str(tmp_path / "prefs.json"))
    with TestClient(create_app(s)) as c:
        assert c.post("/api/v1/device/pair", json={"code": CODE}).status_code == 422  # no address known yet
        r = c.post("/api/v1/device/pair", json={"code": CODE, "host": "127.0.0.1"}).json()
        assert r["paired"] and s.link_token() == token
        assert s.prefs()["device_net"]["ip"] == "127.0.0.1"
    dev.close()
