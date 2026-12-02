import { ArrowLeft, Cpu, Loader2, MessagesSquare, RotateCcw, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { MeetingAnswer } from "../api/types";
import { Button } from "./ui/button";
import { Textarea } from "./ui/primitives";

/* Ask mode: a conversation about all meetings or one meeting. It takes the place of the meeting (transcript and
   note) so the answers have room and follow-up questions can be asked; each question sends the earlier turns. */

export type AskEngine = "local" | "kimi";
export interface AskTurn { q: string; engine: AskEngine; a?: MeetingAnswer; error?: string }
export interface AskChat { key: string; meetingId?: string; label: string; turns: AskTurn[] }

export function AskPanel({ chat, busy, onAsk, onNew, onClose, onOpen }: {
  chat: AskChat; busy: boolean;
  onAsk: (q: string, engine: AskEngine) => void; onNew: () => void; onClose: () => void;
  onOpen: (id: string, at?: number) => void;
}) {
  const [q, setQ] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const one = !!chat.meetingId;
  const n = chat.turns.length;
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [n, busy]);
  useEffect(() => { if (!busy) box.current?.focus(); }, [busy]);
  const send = (engine: AskEngine) => {
    const t = q.trim();
    if (t.length < 3 || busy) return;
    onAsk(t, engine);
    setQ("");
  };
  return (
    <section aria-label="Ask your meetings" className="flex h-[calc(100vh-40px)] min-h-[420px] flex-col rounded-2xl border border-line bg-surface/80">
      <header className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
        <Button size="sm" variant="ghost" onClick={onClose} title={one ? "Back to the meeting" : "Back to the meetings"}>
          <ArrowLeft size={14} aria-hidden /> Back</Button>
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-1.5 text-lg font-extrabold tracking-tight"><MessagesSquare size={17} aria-hidden /> Ask</h2>
          <p className="truncate text-xs text-muted">{one ? <>About <b className="text-ink">{chat.label}</b> · its notes and whole transcript</> : "Across all your meetings"}</p>
        </div>
        {n > 0 && <Button size="sm" variant="ghost" disabled={busy} onClick={onNew} title="Start over: forget the questions so far">
          <RotateCcw size={13} aria-hidden /> New conversation</Button>}
      </header>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4" aria-live="polite">
        {n === 0 && <p className="py-10 text-center text-sm text-muted">Ask a question below{one ? " about this meeting" : ""}.</p>}
        {chat.turns.map((t, i) => (
          <div key={i} className="space-y-2">
            <div className="flex justify-end">
              <p className="max-w-[80%] whitespace-pre-line rounded-2xl rounded-br-md bg-ink px-3.5 py-2 text-sm text-paper">{t.q}</p>
            </div>
            {t.a ? (
              <div className="max-w-[92%] space-y-2 rounded-2xl rounded-bl-md border border-line bg-surface px-4 py-3 text-sm">
                <p className="whitespace-pre-line leading-relaxed">{t.a.answer}</p>
                {t.a.sources.length > 0 && <div className="space-y-1">
                  <p className="text-xs font-semibold text-muted">Sources · click to open the meeting there</p>
                  <div className="flex flex-wrap gap-1">{t.a.sources.map((s, j) => (
                    <button key={j} className="rounded-full border border-line px-2 py-0.5 text-xs hover:bg-paper-2"
                      title={s.at ? `Open “${s.title}” at ${s.at}` : `Open “${s.title}”`} onClick={() => onOpen(s.meeting_id, s.start_s ?? undefined)}>
                      {one ? (s.at || "Notes") : s.title}{!one && s.at && ` @ ${s.at}`}</button>))}</div></div>}
                <p className="text-xs text-muted">Answered by {t.a.engine.startsWith("local/") ? "this PC" : t.a.engine}.</p>
              </div>
            ) : t.error ? (
              <p className="max-w-[92%] rounded-2xl rounded-bl-md border border-danger-line bg-danger-soft px-4 py-3 text-sm text-danger">{t.error}</p>
            ) : (
              <p className="flex items-center gap-2 text-sm text-muted"><Loader2 size={14} className="animate-spin" aria-hidden />
                {t.engine === "kimi" ? "Kimi is answering…" : "Answering on this PC… (up to a minute)"}</p>
            )}
          </div>))}
        <div ref={end} />
      </div>

      <footer className="border-t border-line p-3">
        <div className="flex items-end gap-2">
          <Textarea ref={box} rows={2} aria-label={n ? "Ask a follow-up question" : "Ask a question"} value={q} disabled={busy}
            placeholder={n ? "Ask a follow-up…  (Enter to send, Shift+Enter for a new line)" : "Ask a question…"}
            className="min-h-[44px] flex-1 resize-none text-sm" onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send("local"); } }} />
          <div className="flex flex-col gap-1">
            <Button size="sm" variant="primary" disabled={busy || q.trim().length < 3} onClick={() => send("local")} title="Answer on this PC">
              <Cpu size={12} aria-hidden /> Ask</Button>
            <Button size="sm" variant="ghost" disabled={busy || q.trim().length < 3} onClick={() => send("kimi")} title="Ask Kimi instead (uses your AI budget)">
              <Sparkles size={12} aria-hidden /> Kimi</Button>
          </div>
        </div>
      </footer>
    </section>
  );
}
