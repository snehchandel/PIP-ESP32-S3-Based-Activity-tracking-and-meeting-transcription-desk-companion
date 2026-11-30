"""The app window (WebView2) must never show an old build: the page is served with no-cache (BUG-021)."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from service import main
from service.config import Settings
from service.main import create_app


@pytest.mark.skipif(not (main.UI_DIST / "index.html").exists(), reason="desktop UI not built")
def test_the_page_is_revalidated_on_every_load(tmp_path) -> None:  # type: ignore[no-untyped-def]
    s = Settings(pip_db_path=str(tmp_path / "t.db"), pip_transport="none", pip_use_keyring=False,
                 pip_stt_preload=False, pip_weather=False, pip_prefs_path=str(tmp_path / "prefs.json"))
    with TestClient(create_app(s)) as c:
        for path in ("/", "/meetings", "/index.html"):
            r = c.get(path)
            assert r.status_code == 200 and r.headers["cache-control"] == "no-cache", path
