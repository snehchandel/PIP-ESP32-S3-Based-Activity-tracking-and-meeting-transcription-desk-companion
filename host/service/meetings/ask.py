"""Questions about meetings, answered from the few passages that matter (retrieval), never whole transcripts.

1. Search: the question's words -> SQLite FTS5 (porter stemming, bm25) over speaker turns and summary parts
   of every meeting. No AI, no tokens, milliseconds.
2. No hit -> "not found" without calling any model (the cheapest answer is the one never asked).
3. Context: for each hit, the turn plus the turns around it, grouped by meeting with its one-paragraph summary,
   capped at ~6,000 characters (~1,500 tokens) - versus ~15k tokens for a single hour of transcript.
4. One model call (local by default, Kimi on request) answers with [Meeting @ mm:ss] citations.

One meeting (the meeting open in the app): its notes plus its whole transcript when that fits the model's context
(an hour is ~12k tokens), otherwise its notes plus the passages that match. Questions like "what were the
takeaways?" share no words with the answer, so a single meeting is never answered from keyword hits alone."""
from __future__ import annotations

import re
from collections.abc import Callable
from typing import Any

from .export import _local, clock, speaker_turns
from .store import MeetingRepo

CONTEXT_CHARS = 6000
MAX_HITS = 14
STOP = set("""a about above after again all am an and any are as at be been before being below between both but by
can could did do does doing down during each few for from further had has have having he her here hers him his how
i if in into is it its itself just me more most my no nor not now of off on once only or other our out over own
same she should so some such than that the their them then there these they this those through to too under until
up very was we were what when where which while who whom why will with would you your yours meeting meetings said
say says tell talked talk discussed discuss anything something did does someone anyone""".split())

ASK_PROMPT = """You answer questions about the user's meetings using ONLY the excerpts below (each excerpt starts
with its meeting and time). Cite every fact as [Meeting title @ mm:ss] (or [Meeting title] for summary lines).
If the excerpts do not contain the answer, say so in one sentence - never guess. Be brief: at most 6 sentences
or a short list. Plain text, no markdown headings."""

ONE_PROMPT = """You answer questions about ONE meeting using ONLY its notes and transcript below (transcript lines
are "[mm:ss] Speaker: words"). Cite facts from the transcript as [mm:ss]. If the meeting does not contain the
answer, say so in one sentence - never guess. Be brief: at most 6 sentences or a short list, unless the question
asks for more (a full list, a recap). Plain text, no markdown headings."""

ONE_TRANSCRIPT_CHARS = 52000  # ~12.4k tokens: with the notes and the answer it fits a 16k local context
HISTORY_TURNS = 4             # earlier questions + answers sent with a follow-up
HISTORY_ANSWER_CHARS = 900    # each earlier answer, cut

TextLLM = Callable[[str, str], str]  # (system, user) -> answer
History = list[dict[str, str]]       # [{"question": ..., "answer": ...}, ...] oldest first


def history_block(history: History | None) -> str:
    """Earlier turns of the conversation, so a follow-up ("who owns that?") can be understood. Empty if none."""
    turns = [h for h in (history or []) if str(h.get("question") or "").strip()][-HISTORY_TURNS:]
    if not turns:
        return ""
    lines = ["Earlier in this conversation (use it to understand follow-up questions; facts still come only from "
             "the material below):"]
    for h in turns:
        lines.append(f"Q: {' '.join(str(h['question']).split())[:300]}")
        lines.append(f"A: {' '.join(str(h.get('answer') or '').split())[:HISTORY_ANSWER_CHARS]}")
    return "\n".join(lines) + "\n\n"


def _merged_hits(repo: MeetingRepo, question: str, history: History | None,
                 meeting_id: str | None) -> list[dict[str, Any]]:
    """Passages for the question, then for the last earlier questions (a follow-up rarely repeats the topic)."""
    asked = [question] + [str(h.get("question") or "") for h in reversed((history or [])[-2:])]
    out: list[dict[str, Any]] = []
    seen: set[tuple[Any, ...]] = set()
    for i, q in enumerate(asked):
        for h in search(repo, q, limit=MAX_HITS * 2 if i == 0 else MAX_HITS // 2, meeting_id=meeting_id):
            key = (h["meeting_id"], h["kind"], h["start_s"])
            if key not in seen:
                seen.add(key)
                out.append(h)
    return out


def fts_query(question: str, any_word: bool = False) -> str:
    words = [w for w in re.findall(r"[\w']+", question.lower()) if len(w) > 1 and w not in STOP]
    words = list(dict.fromkeys(w.strip("'") for w in words if w.strip("'")))[:12]
    return (" OR " if any_word else " ").join(f'"{w}"' for w in words)


def search(repo: MeetingRepo, question: str, limit: int = 20, meeting_id: str | None = None) -> list[dict[str, Any]]:
    """Every word first (precise); if that finds nothing, any word (broad)."""
    for any_word in (False, True):
        q = fts_query(question, any_word)
        if not q:
            return []
        hits = repo.search(q, limit, meeting_id)
        if hits:
            for h in hits:
                start = _local(h.pop("started_at"), h.pop("timezone"))
                h["date"] = start.strftime("%Y-%m-%d %H:%M") if start else ""
                h["at"] = clock(h["start_s"]) if h["kind"] == "turn" else ""
            return hits
    return []


def build_context(repo: MeetingRepo, hits: list[dict[str, Any]], budget: int = CONTEXT_CHARS) -> tuple[str, list[dict[str, Any]]]:
    """Excerpts for the model + the sources they came from (best meetings first, each hit with its neighbours)."""
    by_meeting: dict[str, list[dict[str, Any]]] = {}
    for h in hits[:MAX_HITS]:
        by_meeting.setdefault(h["meeting_id"], []).append(h)
    blocks, sources, used = [], [], 0
    for mid, mh in by_meeting.items():
        m = repo.get(mid)
        if m is None:
            continue
        names = {sp["key"]: sp["name"] for sp in m["speakers"]}
        turns = speaker_turns(repo.segments(mid), names)
        starts = [t for _, t, _ in turns]
        # the date only: a clock time here ("09:18") was copied into citations as if it were a place in the recording
        lines = [f"## {m['title']} (recorded {mh[0]['date'][:10]})"]
        if (m.get("summary") or {}).get("summary"):
            lines.append("Summary: " + m["summary"]["summary"][:500])
        picked: set[int] = set()
        for h in mh:
            if h["kind"] != "turn":
                if h["kind"] not in ("title", "summary"):
                    lines.append(f"{h['kind'].capitalize()}: {h['text'][:300]}")
                sources.append({"meeting_id": mid, "title": m["title"], "date": h["date"], "kind": h["kind"],
                                "start_s": None, "at": ""})
                continue
            i = min(range(len(starts)), key=lambda k: abs(starts[k] - h["start_s"])) if starts else -1
            for k in (i - 1, i, i + 1):
                if 0 <= k < len(turns) and k not in picked:
                    picked.add(k)
            sources.append({"meeting_id": mid, "title": m["title"], "date": h["date"], "kind": "turn",
                            "start_s": h["start_s"], "at": h["at"]})
        for k in sorted(picked):
            n, t, x = turns[k]
            lines.append(f"[{clock(t)}] {n}: {x[:600]}")
        block = "\n".join(lines)
        if used + len(block) > budget:
            block = block[: max(0, budget - used)]
        if block:
            blocks.append(block)
            used += len(block)
        if used >= budget:
            break
    seen, uniq = set(), []
    for s in sources:
        key = (s["meeting_id"], s["kind"], s["start_s"])
        if key not in seen:
            seen.add(key)
            uniq.append(s)
    return "\n\n".join(blocks), uniq[:12]


def ask(repo: MeetingRepo, llm: TextLLM, question: str, meeting_id: str | None = None,
        history: History | None = None) -> dict[str, Any]:
    hits = _merged_hits(repo, question, history, meeting_id)
    if not hits:
        return {"answer": "I couldn't find anything about that in your meetings.", "sources": [], "context_chars": 0}
    context, sources = build_context(repo, hits)
    answer = llm(ASK_PROMPT, f"{history_block(history)}Question: {question}\n\nExcerpts:\n{context}")
    return {"answer": answer, "sources": cited_sources(repo, answer, sources), "context_chars": len(context)}


CITE = re.compile(r"\[([^\[\]@]{2,120}?)(?:\s*@\s*(\d{1,2}:\d{2}(?::\d{2})?))?\]")


def _secs(at: str) -> float:
    b = [int(x) for x in at.split(":")]
    return float(b[0] * 3600 + b[1] * 60 + b[2] if len(b) == 3 else b[0] * 60 + b[1])


def cited_sources(repo: MeetingRepo, answer: str, read: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The places the answer actually cites ([Meeting @ mm:ss] / [Meeting]), in the order it cites them, once each -
    not every passage it was given. A time past the end of the recording is dropped (it was a clock time). When the
    answer cites nothing, one button per meeting it read (its first passage with a time)."""
    by_title = {s["title"].strip().lower(): s for s in read}
    out: list[dict[str, Any]] = []
    seen: set[tuple[str, float | None]] = set()
    for title, at in CITE.findall(answer):
        base = by_title.get(title.strip().lower())
        if base is None:
            continue
        start: float | None = _secs(at) if at else None
        m = repo.get(base["meeting_id"])
        if start is not None and m is not None and start > float(m.get("duration_s") or 0) + 1:
            start = None
        key = (base["meeting_id"], start)
        if key in seen or (start is None and any(k[0] == base["meeting_id"] for k in seen)):
            continue
        seen.add(key)
        out.append({**base, "kind": "turn" if start is not None else "summary", "start_s": start,
                    "at": clock(start) if start is not None else ""})
    if out:
        # a meeting cited both with and without a time: the timed buttons are enough
        timed = {s["meeting_id"] for s in out if s["start_s"] is not None}
        return [s for s in out if s["start_s"] is not None or s["meeting_id"] not in timed][:8]
    first: dict[str, dict[str, Any]] = {}
    for s in read:
        cur = first.get(s["meeting_id"])
        if cur is None or (cur["start_s"] is None and s["start_s"] is not None):
            first[s["meeting_id"]] = s
    return list(first.values())[:5]


def _bullets(items: list[Any]) -> str:
    return "\n".join(f"- {x}" for x in items)


def notes_block(m: dict[str, Any]) -> str:
    """The meeting's notes as plain text: outcome, summary, key points, decisions, action items, template sections."""
    sm = m.get("summary") or {}
    parts = [f"Meeting: {m['title']}"]
    for key, label in (("outcome", "Outcome"), ("summary", "Summary")):
        if sm.get(key):
            parts.append(f"{label}: {sm[key]}")
    for key, label in (("key_points", "Key points"), ("decisions", "Decisions")):
        if sm.get(key):
            parts.append(f"{label}:\n{_bullets(sm[key])}")
    actions = [f"{a.get('task')}" + (f" (owner: {a['owner']})" if a.get("owner") else "")
               for a in sm.get("action_items") or [] if isinstance(a, dict)]
    if actions:
        parts.append(f"Action items:\n{_bullets(actions)}")
    for sec in sm.get("sections") or []:
        c = sec.get("content")
        parts.append(f"{sec.get('title')}:\n" + (_bullets(c) if isinstance(c, list) else str(c)))
    return "\n\n".join(parts)


def _cited(answer: str) -> list[float]:
    """The [mm:ss] / [h:mm:ss] times an answer cites, in order, once each."""
    out: list[float] = []
    # "[12:30]" and lists like "[22:39, 29:07]"
    groups = re.findall(r"\[(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[,;]\s*\d{1,2}:\d{2}(?::\d{2})?)*)\]", answer)
    for at in (t for g in groups for t in re.split(r"\s*[,;]\s*", g)):
        b = [int(x) for x in at.split(":")]
        sec = float(b[0] * 3600 + b[1] * 60 + b[2] if len(b) == 3 else b[0] * 60 + b[1])
        if sec not in out:
            out.append(sec)
    return out


def ask_one(repo: MeetingRepo, llm: TextLLM, question: str, meeting_id: str,
            transcript_chars: int = ONE_TRANSCRIPT_CHARS, history: History | None = None) -> dict[str, Any]:
    """A question about one meeting: its notes + the whole transcript, or the matching passages when it is long."""
    m = repo.get(meeting_id)
    if m is None:
        raise RuntimeError("meeting not found")
    names = {sp["key"]: sp["name"] for sp in m["speakers"]}
    turns = speaker_turns(repo.segments(meeting_id), names)
    start = _local(m.get("started_at"), m.get("timezone") or "UTC")
    date = start.strftime("%Y-%m-%d %H:%M") if start else ""
    if not turns and not m.get("summary"):
        return {"answer": "This meeting has no transcript or notes yet.", "sources": [], "context_chars": 0}
    full = "\n".join(f"[{clock(t)}] {n}: {x}" for n, t, x in turns)
    earlier = history_block(history)
    room = transcript_chars - len(earlier)  # the conversation so far takes its share of the context
    whole = len(full) <= room
    if whole:
        body = full
    else:  # too long for one call: the passages that match, each with its neighbours
        hits = _merged_hits(repo, question, history, meeting_id)
        body = build_context(repo, hits, budget=room)[0] if hits else ""
    context = (notes_block(m) + "\n\nTranscript" + ("" if whole else " (excerpts)") + ":\n"
               + (body or "(no matching lines)"))
    answer = llm(ONE_PROMPT, f"{earlier}Question: {question}\n\n{context}")
    # the times the answer cites become its sources (buttons that jump the player there)
    sources = [{"meeting_id": meeting_id, "title": m["title"], "date": date, "kind": "turn", "start_s": s,
                "at": clock(s)} for s in _cited(answer) if s <= float(m.get("duration_s") or 0) + 1][:8]
    if not sources:
        sources = [{"meeting_id": meeting_id, "title": m["title"], "date": date, "kind": "summary",
                    "start_s": None, "at": ""}]
    return {"answer": answer, "sources": sources, "context_chars": len(context), "whole_transcript": whole}


