"""Part-by-part notes (PIP today) vs map-reduce, on the user's real meetings (a DB copy).

Both get the same careful tail (verify + write-up) and the same chunk size, so only the chunking stage differs:
  parts:  non-overlapping parts cut at speaker turns -> structured JSON notes per part -> structured merge
  mapred: overlapping character chunks (100-token overlap, cut at a sentence/word boundary) -> free-text summary
          per chunk (a generic chunk prompt) -> one structured final call from the joined chunk summaries
Reference: the single-pass careful summary (production path for meetings under ~1 h) and Kimi's where stored.
Usage: python -I tools/compare_summary_chunking.py <copy of pip.db> <out.json>   (needs Ollama with gemma4:e4b)
       python -I tools/compare_summary_chunking.py --score <out.json>
Result and decision: ADR-044. Work on a COPY of the database; the output holds meeting text (keep it out of git)."""
import json
import re
import sys
import time
from statistics import mean
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "host"))

from service.meetings import summarize as S  # noqa: E402
from service.meetings.local_ai import LocalAI  # noqa: E402
from service.meetings.store import MeetingRepo  # noqa: E402
from service.storage.db import Database  # noqa: E402

CHUNK_TOK = 2500
OVERLAP_TOK = 100
CHUNK_PROMPT = ("Provide a concise but comprehensive summary of the following transcript chunk. Capture all key points, "
                "decisions, action items, and mentioned individuals. Keep the [mm:ss] times of what you report. Do not "
                "include reasoning, self-correction, or meta-commentary - output only the summary content.")
CHUNK_SCHEMA = {"type": "object", "properties": {"summary": S._STR}, "required": ["summary"]}


def overlapping(text: str, size: int, overlap: int) -> list[str]:
    out, start = [], 0
    while start < len(text):
        end = min(len(text), start + size)
        if end < len(text):
            cut = max(text.rfind(". ", start, end), text.rfind("\n", start, end))
            if cut <= start + size // 2:
                cut = text.rfind(" ", start, end)
            end = cut + 1 if cut > start else end
        out.append(text[start:end])
        if end >= len(text):
            break
        start = max(end - overlap, start + 1)
    return out


def careful_tail(llm, data, lines, who, head):
    data = S.verify(llm, lines, data)
    return S.write_up(llm, data, lines, who, head)


def run_parts(llm, meeting, segs, ctx):
    lines = S.transcript_lines(meeting, segs)
    who, head = "the participants", f"Meeting: {meeting['title']}\n{ctx}".strip() + "\n\nTranscript:\n"
    parts = S.chunks(lines, int(CHUNK_TOK * S.CHARS_PER_TOKEN))
    notes = []
    for i, part in enumerate(parts):
        p = S.PART_PROMPT.format(i=i + 1, n=len(parts))
        notes.append(llm.chat_json(p, head + part, S.NOTES_SCHEMA, "meeting_notes", max_out=S.ANSWER_BUDGET,
                                   num_ctx=S._ctx(S.est_tokens(p + head + part) + S.SYSTEM_TOKENS, S.ANSWER_BUDGET)))
    merged = "\n\n".join(S._notes_text(i + 1, len(parts), parts[i], notes[i]) for i in range(len(parts)))
    p, body = S.MERGE_PROMPT.format(who=who), head.replace("Transcript:", "Notes of each part:") + merged
    out = S.ANSWER_BUDGET + S.THINK_BUDGET
    data = llm.chat_json(p, body, S.SUMMARY_SCHEMA, "meeting_summary", max_out=out,
                         num_ctx=S._ctx(S.est_tokens(p + body) + S.SYSTEM_TOKENS, out), think=True)
    return S.clean(careful_tail(llm, dict(data), lines, who, head), meeting["title"], [s["name"] for s in meeting["speakers"]]), len(parts)


def run_mapred(llm, meeting, segs, ctx):
    lines = S.transcript_lines(meeting, segs)
    who, head = "the participants", f"Meeting: {meeting['title']}\n{ctx}".strip() + "\n\nTranscript:\n"
    text = "\n".join(lines)
    pieces = overlapping(text, int(CHUNK_TOK * S.CHARS_PER_TOKEN), int(OVERLAP_TOK * S.CHARS_PER_TOKEN))
    sums = []
    for piece in pieces:
        body = f"<transcript_chunk>\n{piece}\n</transcript_chunk>"
        r = llm.chat_json(CHUNK_PROMPT, body, CHUNK_SCHEMA, "meeting_chunk", max_out=1500,
                          num_ctx=S._ctx(S.est_tokens(CHUNK_PROMPT + body) + S.SYSTEM_TOKENS, 1500))
        sums.append(str(r.get("summary", "")))
    joined = "\n\n".join(f"Chunk {i + 1}/{len(sums)}:\n{s}" for i, s in enumerate(sums))
    p, body = S.MERGE_PROMPT.format(who=who), head.replace("Transcript:", "Summaries of each chunk:") + joined
    out = S.ANSWER_BUDGET + S.THINK_BUDGET
    data = llm.chat_json(p, body, S.SUMMARY_SCHEMA, "meeting_summary", max_out=out,
                         num_ctx=S._ctx(S.est_tokens(p + body) + S.SYSTEM_TOKENS, out), think=True)
    return S.clean(careful_tail(llm, dict(data), lines, who, head), meeting["title"], [s["name"] for s in meeting["speakers"]]), len(pieces)


def main():
    db = Database(sys.argv[1])
    repo_m = MeetingRepo(db)
    llm = LocalAI("http://127.0.0.1:11434", "gemma4:e4b")
    results = {}
    ids = [m["id"] for m in repo_m.list() if (m.get("duration_s") or 0) >= 25 * 60]
    for mid in ids:
        m = repo_m.get(mid)
        segs = repo_m.segments(mid)
        ctx = f"Speakers: {', '.join(s['name'] for s in m['speakers'])}"
        rec = {"minutes": round(m["duration_s"] / 60, 1), "stored_engine": m.get("summary_engine"),
               "stored": m.get("summary")}
        for name, fn in (("single", lambda: (S.summarize(llm, m, segs, ctx, careful=True), 1)),
                         ("parts", lambda: run_parts(llm, m, segs, ctx)), ("mapred", lambda: run_mapred(llm, m, segs, ctx))):
            t = time.time()
            try:
                summ, n = fn()
                rec[name] = {"summary": summ, "chunks": n, "seconds": round(time.time() - t, 1)}
            except Exception as e:
                rec[name] = {"error": repr(e), "seconds": round(time.time() - t, 1)}
            print(mid, name, rec[name].get("seconds"), rec[name].get("error", ""), flush=True)
        rec["transcript"] = " ".join(s["text"] for s in segs)
        results[mid] = rec
        Path(sys.argv[2]).write_text(json.dumps(results, indent=1), encoding="utf-8")




def score(path: str) -> None:
    R = json.load(open(path, encoding="utf-8"))


    def words(s):
        return {w for w in re.findall(r"[a-z0-9]+", (s or "").lower()) if len(w) > 2}


    def sim(a, b, th=0.5):
        wa, wb = words(a), words(b)
        return bool(wa and wb) and len(wa & wb) / min(len(wa), len(wb)) >= th


    def secs(k):
        m = re.match(r"\[?(?:(\d+):)?(\d{1,2}):(\d{2})", k or "")
        return None if not m else int(m.group(1) or 0) * 3600 + int(m.group(2)) * 60 + int(m.group(3))


    rows = {"parts": [], "mapred": []}
    for mid, r in R.items():
        tw = words(r["transcript"])
        refs = []
        if "summary" in r.get("single", {}):
            refs.append(("single", r["single"]["summary"]))
        if r.get("stored") and str(r.get("stored_engine", "")).startswith("kimi"):
            refs.append(("kimi", r["stored"]))
        print(f"\n{mid}  {r['minutes']} min  refs={[n for n, _ in refs]}")
        for meth in ("single", "parts", "mapred"):
            x = r.get(meth, {})
            if "summary" not in x:
                print(f"  {meth:7s} ERROR {x.get('error')}")
                continue
            s = x["summary"]
            acts = [a["task"] for a in s["action_items"]]
            dues = [a["due"] for a in s["action_items"] if a.get("due")]
            bad_due = [d for d in dues if not (words(d) <= tw)]
            kp = [secs(k) for k in s.get("key_points", [])]
            kp = [k for k in kp if k is not None]
            bins = max(1, int(r["minutes"] // 5) + 1)
            cover = len({min(bins - 1, k // 300) for k in kp}) / bins
            line = f"  {meth:7s} {x['seconds']:6.1f}s chunks={x['chunks']} acts={len(acts):2d} dec={len(s['decisions']):2d} kp={len(kp):2d} cover={cover:.2f} bad_due={len(bad_due)}"
            if meth != "single":
                recs = []
                for name, ref in refs:
                    ra = [a["task"] for a in ref.get("action_items", [])]
                    if ra:
                        rec = sum(any(sim(t, a) for a in acts) for t in ra) / len(ra)
                        recs.append(rec)
                        line += f" recall_{name}={rec:.2f}"
                allref = [a["task"] for _, ref in refs for a in ref.get("action_items", [])]
                prec = sum(any(sim(a, t) for t in allref) for a in acts) / len(acts) if acts else 0.0
                drec = sum(any(sim(d, e) for e in s["decisions"]) for d in [d for _, ref in refs[:1] for d in ref.get("decisions", [])]) / max(1, len(refs[0][1].get("decisions", []))) if refs else 0
                line += f" prec={prec:.2f} dec_recall={drec:.2f}"
                rows[meth].append({"sec": x["seconds"], "recall": mean(recs) if recs else 0, "prec": prec, "cover": cover,
                                   "bad_due": len(bad_due), "acts": len(acts), "drec": drec})
            print(line)
    print("\nAVERAGES")
    for meth, rs in rows.items():
        print(meth, {k: round(mean(r[k] for r in rs), 2) for k in rs[0]})


if __name__ == "__main__":
    if sys.argv[1] == "--score":
        score(sys.argv[2])
    else:
        main()
