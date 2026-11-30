"""Stop personal data from reaching the public repository.

Runs as the git pre-commit hook (staged changes) and pre-push hook (every commit about to be pushed); see
`.githooks/` and CONTRIBUTING.md. It looks only at ADDED lines and added/changed files and blocks:

* names of real people: speakers you named in meetings, remembered voices, your own name (prefs `my_name`);
* text you said or typed: 6 words in a row from a meeting transcript, a voice command, a summary, a task, step,
  parked note, reminder or alarm; titles of 3+ words of meetings, tasks and the rest, word for word;
* where you are and what you use: PIP's Wi-Fi network name and IP, the away-link host, the weather town and its
  coordinates, this PC's user folder and repository path, e-mail addresses, MAC addresses, API-key-like strings;
* files that are personal by nature: recordings (.wav/.mp3/...), databases, and images outside the folders the
  simulator renders into (a screenshot of the real app or board shows real tasks).

The lists come from this PC's own data (`data/pip.db`, `data/settings.json`) at run time and are never written
anywhere; on a PC without that data only the patterns and file rules apply.

A line that must stay (a fictional name that happens to match, say) can carry the marker `private-ok`. An image
you have looked at and know to be clean: commit with PIP_IMAGES_REVIEWED=1. Nothing here prints secrets: matches
are shown so you can find and remove them, but key-like strings are shortened.

usage: check_private.py --staged | --push <base-sha> <local-sha> | --all
"""
from __future__ import annotations

import json
import os
import re
import socket
import sqlite3
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = Path(os.environ.get("PIP_DATA_DIR") or ROOT / "data")
MARK = "private-ok"
N = 6  # words in a row that count as quoting your own text

PERSONAL_FILES = re.compile(r"\.(wav|mp3|m4a|aac|ogg|opus|flac|webm|raw|pcm|db|sqlite3?|db-wal|db-shm)$", re.IGNORECASE)
IMAGES = re.compile(r"\.(png|jpe?g|gif|webp|bmp|heic)$", re.IGNORECASE)
SIM_IMAGES = ("artifacts/rlcd/raw/", "artifacts/rlcd_acts/", "tests/golden/rlcd/", "artifacts/pip/")
EMAIL = re.compile(r"(?<![\w.@-])[\w.+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+")
EMAIL_OK = re.compile(r"(noreply@anthropic\.com|@example\.(com|org|net)|users\.noreply\.github\.com|^git@github\.com)$",
                      re.IGNORECASE)
MAC = re.compile(r"(?<![0-9A-Fa-f:])([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}(?![0-9A-Fa-f:])")
KEYLIKE = re.compile(r"\b(sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[0-9A-Z]{16})\b")
_STOP_WORDS = ("a an and are as at be but by do for from have he i if in is it its me my no not of on or our so that "
               "the then there they this to us was we what with you your yeah okay ok um uh like just know think")
STOP = frozenset(_STOP_WORDS.split(" "))
DEFAULT_SPEAKER = re.compile(r"^Speaker \d+$")


def words(text: str) -> list[str]:
    return re.findall(r"[a-z0-9]+(?:'[a-z0-9]+)*", text.lower())  # "don't" is one word; 'quotes' are not letters


def shingles(ws: list[str]) -> set[tuple[str, ...]]:
    grams = (tuple(ws[i:i + N]) for i in range(len(ws) - N + 1))
    return {g for g in grams if sum(w not in STOP for w in g) >= 2}


class Private:
    """What counts as personal on this PC."""

    def __init__(self, base: str | None = None) -> None:
        self.base = base  # quoted text already in this commit/tree is not new (code that ended up in a task)
        self.names: set[str] = set()      # whole words, case-sensitive (people, the weather town)
        self.literals: set[str] = set()   # substrings, case-insensitive (SSID, IP, paths)
        self.phrases: set[str] = set()    # short titles, normalised words joined by spaces
        self.grams: set[tuple[str, ...]] = set()
        self._from_db()
        self._from_prefs()
        self._from_pc()

    def _from_db(self) -> None:
        db = DATA / "pip.db"
        if not db.is_file():
            return
        c = sqlite3.connect(f"file:{db}?mode=ro", uri=True)

        def rows(sql: str) -> list[str]:
            try:
                return [r[0] for r in c.execute(sql) if r[0]]
            except sqlite3.Error:
                return []  # an older database without that table/column

        for n in rows("select name from meeting_speakers") + rows("select name from speaker_profiles"):
            if not DEFAULT_SPEAKER.match(n):
                # people's names are capitalised; a speaker called "video" or "room" is not a person
                self.names.update(w for w in re.findall(r"[A-Za-z][A-Za-z'-]+", n) if len(w) >= 3 and w[0].isupper())
        long_text = (rows("select text from meeting_segments") + rows("select raw_text from meeting_segments")
                     + rows("select transcript from voice_sessions") + rows("select summary_json from meetings")
                     + rows("select notes from meetings") + rows("select source_text from parked_tasks")
                     + rows("select tts_script from alarms"))
        for t in long_text:
            self.grams |= shingles(words(t))
        titles = (rows("select title from meetings") + rows("select title from tasks") + rows("select title from steps")
                  + rows("select title from parked_tasks") + rows("select title from reminders")
                  + rows("select title from alarms") + rows("select if_then_cue from tasks"))
        for t in titles:
            ws = words(t)
            if len(ws) >= 3:
                self.phrases.add(" ".join(ws))
            self.grams |= shingles(ws)
        c.close()

    def _from_prefs(self) -> None:
        f = DATA / "settings.json"
        if not f.is_file():
            return
        p = json.loads(f.read_text(encoding="utf-8"))
        me = str(p.get("my_name") or "").strip()
        self.names.update(w for w in me.split() if len(w) >= 3)
        net = p.get("device_net") or {}
        for k in ("ssid", "ip", "host"):
            if isinstance(net, dict) and len(str(net.get(k) or "")) >= 4:
                self.literals.add(str(net[k]))
        if len(str(p.get("away_host") or "")) >= 4:
            self.literals.add(str(p["away_host"]))
        loc = p.get("weather_location") or {}
        if isinstance(loc, dict):
            if loc.get("name"):
                self.names.add(str(loc["name"]))
            for k in ("latitude", "longitude"):
                if isinstance(loc.get(k), (int, float)):
                    self.literals.add(f"{float(loc[k]):.2f}")
        vault = str(p.get("obsidian_vault") or "")
        if vault:
            self.literals.add(vault)

    def _from_pc(self) -> None:
        home = Path.home()
        self.literals |= {str(home), home.as_posix(), str(ROOT), ROOT.as_posix(), f"Users\\{home.name}",
                          f"Users/{home.name}"}
        try:
            for ip in socket.gethostbyname_ex(socket.gethostname())[2]:
                if not ip.startswith("127."):
                    self.literals.add(ip)
        except OSError:
            pass
        self.literals = {x for x in self.literals if len(x) >= 4}

    def known(self, ws: list[str]) -> bool:
        """These words, in a row, are already in the base tree (so this line did not bring them)."""
        if not self.base:
            return False
        pattern = "[^a-z0-9]+".join(re.escape(w) for w in ws)
        r = subprocess.run(["git", "grep", "-q", "-i", "-E", "-e", pattern, self.base, "--"], check=False, cwd=ROOT,
                           capture_output=True)
        return r.returncode == 0

    def problems(self, line: str) -> list[str]:
        if MARK in line:
            return []
        out = []
        for n in self.names:
            if re.search(rf"(?<![A-Za-z]){re.escape(n)}(?![A-Za-z])", line):
                out.append(f"name '{n}'")
        low = line.lower()
        for lit in self.literals:
            if lit.lower() in low:
                out.append(f"personal value '{lit}'")
        ws = words(line)
        joined = f" {' '.join(ws)} "
        for ph in self.phrases:
            if f" {ph} " in joined and not self.known(ph.split()):
                out.append(f"your own title '{ph}'")
                break
        if self.grams and len(ws) >= N:
            hit = next((g for g in shingles(ws) if g in self.grams and not self.known(list(g))), None)
            if hit:
                out.append(f"text from your meetings/tasks '{' '.join(hit)}'")
        for m in EMAIL.finditer(line):
            if not EMAIL_OK.search(m.group(0)):
                out.append(f"e-mail address '{m.group(0)}'")
        for m in MAC.finditer(line):
            if m.group(0).upper() not in ("00:00:00:00:00:00", "FF:FF:FF:FF:FF:FF"):
                out.append(f"MAC address '{m.group(0)}'")
        for m in KEYLIKE.finditer(line):
            out.append(f"API key-like string '{m.group(0)[:6]}...'")
        return out


def git(*args: str) -> str:
    return subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, encoding="utf-8",
                          errors="replace", check=True).stdout


def added(diff_args: list[str]) -> tuple[list[tuple[str, int, str]], list[str]]:
    """(file, line number, text) of every added line, and the files added or changed."""
    lines: list[tuple[str, int, str]] = []
    files = [f for f in git("diff", "--name-only", "--diff-filter=ACMR", *diff_args).splitlines() if f]
    cur, n = "", 0
    for raw in git("diff", "-U0", "--no-color", "--diff-filter=ACMR", *diff_args).splitlines():
        if raw.startswith("+++ "):
            cur = raw[6:] if raw.startswith("+++ b/") else ""
        elif raw.startswith("@@"):
            m = re.search(r"\+(\d+)", raw)
            n = int(m.group(1)) if m else 0
        elif raw.startswith("+") and cur:
            lines.append((cur, n, raw[1:]))
            n += 1
    return lines, files


def tracked() -> tuple[list[tuple[str, int, str]], list[str]]:
    files = [f for f in git("ls-files").splitlines() if f]
    lines = []
    for f in files:
        p = ROOT / f
        if p.is_file() and p.stat().st_size < 3_000_000 and not IMAGES.search(f):
            try:
                text = p.read_text(encoding="utf-8")
            except (UnicodeDecodeError, OSError):
                continue
            lines += [(f, i, t) for i, t in enumerate(text.splitlines(), 1)]
    return lines, files


def main(argv: list[str]) -> int:
    if not argv or argv[0] not in ("--staged", "--push", "--all"):
        print(__doc__.strip().splitlines()[-1])
        return 2
    base: str | None = None
    if argv[0] == "--staged":
        lines, files = added(["--cached"])
        images_ok = os.environ.get("PIP_IMAGES_REVIEWED") == "1"
        base = "HEAD" if subprocess.run(["git", "rev-parse", "-q", "--verify", "HEAD"], check=False, cwd=ROOT,
                                        capture_output=True).returncode == 0 else None
    elif argv[0] == "--push":
        lines, files = added([f"{argv[1]}..{argv[2]}"])
        images_ok = True  # images were judged at commit time
        base = argv[1]
    else:
        lines, files = tracked()
        images_ok = True
    priv = Private(base)
    found: list[str] = []
    for f in files:
        if PERSONAL_FILES.search(f):
            found.append(f"{f}: recordings and databases never go in the repository")
        elif IMAGES.search(f) and not f.startswith(SIM_IMAGES) and not images_ok:
            found.append(f"{f}: image outside the simulator folders - look at it; if it shows nothing personal, "
                         "commit again with PIP_IMAGES_REVIEWED=1")
    for f, n, text in lines:
        if f == "tools/check_private.py":
            continue  # the patterns themselves
        for why in priv.problems(text):
            found.append(f"{f}:{n}: {why}")
    if found:
        print("Personal data check FAILED - this would put private data in the public repository:", file=sys.stderr)
        for x in found[:60]:
            print("  " + x, file=sys.stderr)
        if len(found) > 60:
            print(f"  ... and {len(found) - 60} more", file=sys.stderr)
        print(f"Remove it (or mark a line that is really fine with '{MARK}') and try again.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
