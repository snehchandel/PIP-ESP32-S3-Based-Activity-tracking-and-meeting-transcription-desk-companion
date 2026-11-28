import { Cpu, LayoutList, Laptop, Loader2, Mic, Search, Smartphone, Sparkles, Trash2, Upload, Users, Waypoints, X } from "lucide-react";
import type { DragEvent, KeyboardEvent as ReactKeyboardEvent } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import { useLive } from "../api/live";
import type { MeetingAnswer, MeetingHit, MeetingList, MeetingListItem } from "../api/types";
import { MeetingGraphView, meetingOf } from "../components/MeetingGraph";
import { MeetingReview, StatusBadge } from "../components/MeetingReview";
import { RecordPanel } from "../components/RecordPanel";
import { Button } from "../components/ui/button";
import { Badge, Card, CardTitle, Empty, Input, PageHeader } from "../components/ui/primitives";
import { clock, when } from "../lib/meetingFormat";
import { cn } from "../lib/utils";

/* Meetings: record one (this PC, PIP or a phone), find one (search every transcript, or ask a question), and review
   it (MeetingReview). Everything is transcribed and summarised on this PC. */

const AUDIO = /\.(m4a|mp3|wav|ogg|oga|opus|flac|webm|aac|mp4|mov|mkv|wma)$/i;
const SOURCE_ICON = { DEVICE: Mic, PC: Laptop, PHONE: Smartphone, APP: Smartphone, IMPORT: Upload } as const;

function useImport(onDone: (id: string) => void) {
  const { run } = useLive();
  const [busy, setBusy] = useState("");
  const upload = useCallback(async (f: File) => {
    setBusy(f.name);
    const r = await run(() => api.importMeeting(f, f.name.replace(/\.[^.]+$/, "")));
    setBusy("");
    if (r) onDone(r.id);
  }, [run, onDone]);
  return { busy, upload };
}

/** One box: Enter finds the words in every transcript and summary (no AI); "Ask" answers a question from them. */
function FindBox({ onOpen }: { onOpen: (id: string, at?: number) => void }) {
  const { run } = useLive();
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<"" | "find" | "local" | "kimi">("");
  const [hits, setHits] = useState<MeetingHit[] | null>(null);
  const [answer, setAnswer] = useState<MeetingAnswer | null>(null);
  const ok = q.trim().length >= 2;
  const go = async (kind: "find" | "local" | "kimi") => {
    if (!ok) return;
    setBusy(kind);
    if (kind === "find") {
      const r = await run(() => api.searchMeetings(q.trim()));
      if (r) { setHits(r.hits); setAnswer(null); }
    } else {
      const r = await run(() => api.askMeetings(q.trim(), kind));
      if (r) { setAnswer(r); setHits(null); }
    }
    setBusy("");
  };
  const clear = () => { setQ(""); setHits(null); setAnswer(null); };
  return (
    <div className="space-y-2">
      <div className="relative">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
        <Input aria-label="Search all meetings or ask a question" className="pl-9 pr-8" value={q}
          placeholder="Search all meetings…" onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") void go("find"); if (e.key === "Escape") clear(); }} />
        {q && <button aria-label="Clear the search" onClick={clear} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted hover:bg-paper-2">
          <X size={14} /></button>}
      </div>
      {ok && (
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" disabled={busy !== ""} onClick={() => void go("find")}>
            {busy === "find" ? <Loader2 size={13} className="animate-spin" aria-hidden /> : <Search size={13} aria-hidden />} Find</Button>
          <Button size="sm" variant="primary" disabled={busy !== "" || q.trim().length < 3} onClick={() => void go("local")}
            title="Answer it from your meetings, on this PC">
            {busy === "local" ? <Loader2 size={13} className="animate-spin" aria-hidden /> : <Cpu size={13} aria-hidden />} Ask</Button>
          <Button size="sm" variant="ghost" disabled={busy !== "" || q.trim().length < 3} onClick={() => void go("kimi")} title="Ask Kimi instead (uses your AI budget)">
            {busy === "kimi" ? <Loader2 size={13} className="animate-spin" aria-hidden /> : <Sparkles size={13} aria-hidden />} Kimi</Button>
        </div>)}
      {answer && (
        <div className="space-y-2 rounded-xl border border-line bg-white/70 p-3 text-sm" role="status">
          <p className="whitespace-pre-line leading-relaxed">{answer.answer}</p>
          {answer.sources.length > 0 && <div className="flex flex-wrap gap-1.5">{answer.sources.map((s, i) => (
            <button key={i} className="rounded-full border border-line bg-white px-2 py-0.5 text-xs hover:bg-paper-2"
              onClick={() => onOpen(s.meeting_id, s.start_s ?? undefined)}>{s.title}{s.at && ` @ ${s.at}`}</button>))}</div>}
          <p className="text-xs text-muted">Answered by {answer.engine.startsWith("local/") ? "this PC" : answer.engine}.</p>
        </div>)}
      {hits && (hits.length === 0 ? <p className="text-sm text-muted">Nothing found.</p> : (
        <ul className="max-h-80 space-y-0.5 overflow-y-auto rounded-xl border border-line bg-white/70 p-1">
          {hits.map((h, i) => (
            <li key={i}><button className="w-full rounded-lg px-2 py-1.5 text-left text-sm hover:bg-paper-2/70" onClick={() => onOpen(h.meeting_id, h.start_s)}>
              <span className="font-semibold">{h.title}</span> <span className="text-xs text-muted">{h.date}{h.at && ` @ ${h.at}`}{h.speaker && ` · ${h.speaker}`}</span>
              <span className="block text-muted">{h.snippet.split("**").map((part, j) => (j % 2 ? <b key={j} className="text-ink">{part}</b> : <span key={j}>{part}</span>))}</span>
            </button></li>))}
        </ul>))}
    </div>
  );
}

function MeetingRow({ m, selected, onPick }: { m: MeetingListItem; selected: boolean; onPick: () => void }) {
  const Icon = SOURCE_ICON[m.source as keyof typeof SOURCE_ICON] ?? Mic;
  return (
    <button onClick={onPick} aria-pressed={selected}
      className={cn("w-full rounded-xl border px-3 py-2 text-left", selected ? "border-ink bg-white" : "border-line bg-white/50 hover:bg-white")}>
      <p className="flex items-center gap-1.5 truncate text-sm font-semibold"><Icon size={12} className="shrink-0 text-muted" aria-hidden />
        <span className="truncate">{m.title}</span></p>
      <p className="text-xs text-muted">{when(m)} · <span className="tabular">{clock(m.duration_s)}</span></p>
      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        {m.status !== "READY" && <StatusBadge m={m} />}
        {(m.summary_status === "QUEUED" || m.summary_status === "SUMMARIZING") && <Badge><Loader2 size={11} className="animate-spin" aria-hidden />Summarising</Badge>}
        {m.speaker_names.length > 0 && <span className="flex items-center gap-1 truncate text-xs text-muted"><Users size={11} aria-hidden /> {m.speaker_names.join(", ")}</span>}
      </div>
    </button>
  );
}

export default function MeetingsView() {
  const { meetingEvt, run, streamsN } = useLive();
  const [list, setList] = useState<MeetingList | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [jump, setJump] = useState<{ t: number; n: number } | null>(null);
  const [node, setNode] = useState<string | null>(null);
  const [drop, setDrop] = useState(false);
  const [params, setParams] = useSearchParams();
  const tab = params.get("view") === "graph" ? "graph" : "list";
  const setTab = (t: "list" | "graph") => setParams(t === "graph" ? { view: "graph" } : {}, { replace: true });
  const input = useRef<HTMLInputElement>(null);
  const pick = (id: string | null) => { setSel(id); setNode(id ? `meeting:${id}` : null); };
  const open = (id: string, at?: number) => { pick(id); setJump(at !== undefined ? { t: at, n: Date.now() } : null); };
  const pickNode = (id: string | null) => { setNode(id); const mid = meetingOf(id); if (mid) setSel(mid); };
  const openInList = (mid: string) => { setSel(mid); setTab("list"); window.scrollTo({ top: 0 }); };
  const tabKeys = (e: ReactKeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const next = tab === "list" ? "graph" : "list";
    setTab(next);
    document.getElementById(`meetings-tab-${next}`)?.focus();
  };
  const [voices, setVoices] = useState<{ id: string; name: string }[]>([]);
  const load = useCallback(() => {
    void api.meetings().then((l) => {
      setList(l);
      setSel((s) => (s && l.meetings.some((m) => m.id === s) ? s : l.meetings[0]?.id ?? null));
    }).catch(() => undefined);
    void api.voices().then(setVoices).catch(() => undefined);
  }, []);
  useEffect(() => { load(); }, [load, streamsN]);
  const tick = meetingEvt.status === "TRANSCRIBING" && meetingEvt.progress !== undefined;
  useEffect(() => { if (meetingEvt.n > 0 && !tick) load(); }, [meetingEvt, tick, load]);
  const imported = useCallback((id: string) => { pick(id); load(); }, [load]);
  const { busy: importing, upload } = useImport(imported);

  const all: MeetingListItem[] = (list?.meetings ?? []).map((m) => (tick && m.id === meetingEvt.id
    ? { ...m, status: "TRANSCRIBING", progress: meetingEvt.progress ?? m.progress } : m));
  const items = all.filter((m) => !m.archived);
  const archived = all.filter((m) => m.archived);
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrop(false);
    const f = [...e.dataTransfer.files].find((x) => x.type.startsWith("audio/") || x.type.startsWith("video/") || AUDIO.test(x.name));
    if (f) void upload(f);
  };

  return (
    <div onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDrop(true); } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDrop(false); }} onDrop={onDrop} className="relative">
      {drop && <div className="pointer-events-none fixed inset-4 z-40 flex items-center justify-center rounded-3xl border-4 border-dashed border-amber bg-paper/80 text-xl font-bold">
        Drop the recording to transcribe it</div>}
      <PageHeader title="Meetings"
        subtitle="Record on this PC, on PIP or with a phone. Transcribed and summarised on this PC — nothing leaves it."
        actions={<>
          <input ref={input} type="file" accept="audio/*,video/*,.m4a,.mp3,.wav,.ogg,.flac,.webm" className="hidden" aria-label="Audio file to transcribe"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f); }} />
          <Button size="sm" disabled={!!importing} onClick={() => input.current?.click()} title="Or drag a file onto this page">
            {importing ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Upload size={14} aria-hidden />}
            {importing ? `Importing ${importing}…` : "Import a recording"}</Button>
          <div role="tablist" aria-label="Meetings view" className="inline-flex rounded-full border border-line bg-white/70 p-0.5" onKeyDown={tabKeys}>
            {([["list", "List", LayoutList], ["graph", "Graph", Waypoints]] as const).map(([t, name, Icon]) => (
              <button key={t} id={`meetings-tab-${t}`} type="button" role="tab" aria-selected={tab === t} aria-controls={`meetings-panel-${t}`}
                tabIndex={tab === t ? 0 : -1} onClick={() => setTab(t)}
                className={cn("inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-sm font-semibold transition-colors",
                  tab === t ? "bg-ink text-paper" : "text-ink-2 hover:bg-paper-2")}>
                <Icon size={14} aria-hidden /> {name}</button>))}
          </div>
        </>} />
      {tab === "graph" ? (
        <div role="tabpanel" id="meetings-panel-graph" aria-labelledby="meetings-tab-graph">
          <MeetingGraphView selected={node} onSelect={pickNode} onOpenMeeting={openInList} />
        </div>
      ) : (
        <div role="tabpanel" id="meetings-panel-list" aria-labelledby="meetings-tab-list">
          <RecordPanel onOpen={(id) => { load(); pick(id); }} />
          <div className="grid gap-5 lg:grid-cols-[290px_minmax(0,1fr)]">
            <div className="space-y-4">
              <Card aria-label="All meetings" className="p-3">
                <FindBox onOpen={open} />
                <div className="mt-3 border-t border-line pt-3">
                  {items.length === 0 ? <Empty>No meetings yet. Record one above, or drop an audio file on this page.</Empty> : (
                    <ul className="space-y-1.5">{items.map((m) => <li key={m.id}><MeetingRow m={m} selected={sel === m.id} onPick={() => open(m.id)} /></li>)}</ul>)}
                </div>
                {archived.length > 0 && (
                  <details className="mt-3 border-t border-line pt-2">
                    <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-muted">Archived ({archived.length})</summary>
                    <p className="mt-1 text-xs text-muted">Kept, but left out of search, questions, action lists and the calendar.</p>
                    <ul className="mt-1.5 space-y-1">{archived.map((m) => <li key={m.id}><MeetingRow m={m} selected={sel === m.id} onPick={() => open(m.id)} /></li>)}</ul>
                  </details>)}
                {list && list.status.queued > 0 && <p className="mt-2 text-xs text-muted">{list.status.queued} waiting to be transcribed.</p>}
                {list && list.status.summaries_queued > 0 && <p className="mt-1 text-xs text-muted">{list.status.summaries_queued} summary(ies) in progress or waiting.</p>}
              </Card>
              <Card aria-label="Remembered voices" className="p-4">
                <CardTitle>Remembered voices</CardTitle>
                {voices.length === 0 ? <p className="text-xs text-muted">Name a speaker in a meeting and PIP learns their voice.</p> : (
                  <ul className="space-y-1">{voices.map((v) => (
                    <li key={v.id} className="flex items-center justify-between gap-2 text-sm"><span className="truncate">{v.name}</span>
                      <Button size="sm" variant="ghost" aria-label={`Forget ${v.name}'s voice`}
                        onClick={async () => { await run(() => api.forgetVoice(v.id)); load(); }}><Trash2 size={13} aria-hidden /> Forget</Button></li>))}</ul>)}
              </Card>
            </div>
            {sel ? <MeetingReview key={sel} id={sel} jumpTo={jump} onDeleted={() => { pick(null); load(); }}
              onShowInGraph={() => { setNode(`meeting:${sel}`); setTab("graph"); }} />
              : <Card><Empty>Pick a meeting to review it.</Empty></Card>}
          </div>
        </div>
      )}
    </div>
  );
}
