import { Archive, ArchiveRestore, Bot, ClipboardCopy, Cpu, Download, Keyboard, Loader2, Pencil, RefreshCw, Search, Sparkles, Trash2,
  UserPlus, Waypoints } from "lucide-react";
import type { CSSProperties } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api/client";
import { useLive } from "../api/live";
import type { MeetingDetail, Segment, Speaker, SpeechModelOption, SummaryTemplate } from "../api/types";
import { actionsText, copyText, summaryText, transcriptText } from "../lib/copy";
import { clock, speakerColor, when } from "../lib/meetingFormat";
import { cn } from "../lib/utils";
import { ActionItems } from "./ActionItems";
import { SummaryHandoff } from "./SummaryHandoff";
import { Button } from "./ui/button";
import { Dialog } from "./ui/dialog";
import { Menu } from "./ui/menu";
import { Badge, Card, Empty, Input, Label, Select, Textarea } from "./ui/primitives";

/* One meeting, laid out for review: the recording on top (it stays in view), the transcript on the left (click a
   time to listen, the line being played is highlighted and followed), and on the right the summary, action items,
   speakers and notes. The divider between the two can be dragged. Keyboard: Space play/pause, J / L back / ahead
   5 s, / search the transcript, N / Shift+N next / previous match. */

const SOURCE: Record<string, string> = { DEVICE: "recorded on PIP", IMPORT: "imported", PC: "recorded on this PC",
  PHONE: "recorded on a phone", APP: "recorded by an app" };
const RATIO_KEY = "pip.review.ratio";
type Side = "summary" | "actions" | "speakers" | "notes";

export function StatusBadge({ m }: { m: { status: string; progress: number } }) {
  if (m.status === "RECORDING") return <Badge tone="amber"><span className="h-2 w-2 animate-pulse rounded-full bg-[#c0392b]" />Recording</Badge>;
  if (m.status === "TRANSCRIBING") return <Badge tone="amber"><Loader2 size={11} className="animate-spin" aria-hidden />Transcribing {Math.round(m.progress * 100)}%</Badge>;
  if (m.status === "QUEUED") return <Badge>Waiting to transcribe</Badge>;
  if (m.status === "FAILED") return <Badge className="border-[#e7c2b8] bg-[#fbeee9] text-[#8a3b2e]">Failed</Badge>;
  return <Badge tone="sage">Ready</Badge>;
}

function SpeakerRow({ m, sp, others, reload }: { m: MeetingDetail; sp: Speaker; others: Speaker[]; reload: () => void }) {
  const { run } = useLive();
  const [name, setName] = useState(sp.name);
  const [remember, setRemember] = useState(true);
  const dirty = name.trim() && name.trim() !== sp.name;
  const save = async () => {
    if (!dirty) return;
    await run(() => api.renameSpeaker(m.id, sp.key, name.trim(), remember));
    reload();
  };
  return (
    <li className="rounded-xl border border-line bg-white/60 p-2.5">
      <div className="flex items-center gap-2">
        <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: speakerColor(sp.key) }} aria-hidden />
        <Input aria-label={`Name for ${sp.name}`} value={name} className="h-8" onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") void save(); }} />
        <Button size="sm" variant={dirty ? "primary" : "outline"} disabled={!dirty} onClick={() => void save()}>Save</Button>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 pl-5 text-xs text-muted">
        <span className="tabular">{sp.segments} lines · {clock(sp.talk_s)}</span>
        {sp.auto && <Badge tone="sage" title="Named from a voice PIP remembers">recognised</Badge>}
        {dirty && <label className="flex items-center gap-1"><input type="checkbox" aria-label="Remember this voice" checked={remember}
          onChange={(e) => setRemember(e.target.checked)} /> Remember this voice</label>}
        {others.length > 0 && (
          <Select aria-label={`Merge ${sp.name} into another speaker`} className="ml-auto h-7 w-auto py-0 text-xs" value=""
            onChange={async (e) => {
              if (!e.target.value) return;
              await run(() => api.mergeSpeaker(m.id, sp.key, e.target.value));
              reload();
            }}>
            <option value="">Same person as…</option>
            {others.map((o) => <option key={o.key} value={o.key}>{o.name}</option>)}
          </Select>
        )}
      </div>
    </li>
  );
}

function SegmentRow({ m, seg, speakers, playing, hit, onSeek, reload }: {
  m: MeetingDetail; seg: Segment; speakers: Speaker[]; playing: boolean; hit: boolean; onSeek: (t: number) => void; reload: () => void;
}) {
  const { run } = useLive();
  const [edit, setEdit] = useState(false);
  const [text, setText] = useState(seg.text);
  const save = async () => {
    setEdit(false);
    if (text.trim() && text.trim() !== seg.text) {
      await run(() => api.patchSegment(m.id, seg.id, { text: text.trim() }));
      reload();
    }
  };
  return (
    <li data-start={seg.start_s} className={cn("group grid grid-cols-[48px_minmax(0,1fr)] items-start gap-x-2 rounded-lg px-2 py-1.5 [content-visibility:auto] [contain-intrinsic-size:auto_52px]",
      playing ? "bg-amber-soft/70" : hit ? "bg-[#fff4c2]" : "hover:bg-paper-2/60")} data-testid="segment">
      <button className="tabular pt-0.5 text-left text-xs font-semibold text-muted hover:text-ink" onClick={() => onSeek(seg.start_s)}
        aria-label={`Play from ${clock(seg.start_s)}`}>{clock(seg.start_s)}</button>
      <div className="min-w-0">
        <select aria-label="Speaker of this line" value={seg.speaker_key}
          className="-ml-1 h-6 max-w-full rounded-md border border-transparent bg-transparent px-1 text-[13px] font-bold hover:border-line focus:border-amber"
          style={{ color: speakerColor(seg.speaker_key) }} onChange={async (e) => {
            await run(() => api.patchSegment(m.id, seg.id, { speaker_key: e.target.value }));
            reload();
          }}>
          {speakers.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
        </select>
        {edit ? (
          <Textarea autoFocus value={text} className="min-h-16" onChange={(e) => setText(e.target.value)} onBlur={() => void save()}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void save(); } if (e.key === "Escape") { setText(seg.text); setEdit(false); } }} />
        ) : (
          <p className="flex gap-1 text-sm leading-relaxed">
            <span className="flex-1">{seg.text}</span>
            <button className="h-6 shrink-0 rounded p-1 text-muted opacity-0 hover:text-ink group-hover:opacity-100 focus:opacity-100"
              aria-label="Edit this line" onClick={() => setEdit(true)}><Pencil size={13} /></button>
          </p>
        )}
      </div>
    </li>
  );
}

function RetranscribeDialog({ m, open, onOpenChange, onDone }: { m: MeetingDetail; open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const { run } = useLive();
  const [models, setModels] = useState<SpeechModelOption[]>([]);
  const [model, setModel] = useState("");
  const [people, setPeople] = useState("auto");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    void api.speechModels().then((r) => { setModels(r.models); setModel((x) => x || r.models[0]?.id || ""); }).catch(() => undefined);
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Transcribe again"
      description="For a better transcript (a bigger model) or another language. Names you gave carry over; the summary is made again and what you did with its action items is kept.">
      <div className="space-y-3">
        <div><Label htmlFor="rt-model">Speech model</Label>
          <Select id="rt-model" value={model} onChange={(e) => setModel(e.target.value)}>
            {models.map((x) => <option key={x.id} value={x.id}>{x.name} · {x.languages}</option>)}
          </Select>
          {m.speech_model && <p className="mt-1 text-xs text-muted">This transcript was made with {m.speech_model}.</p>}</div>
        <div><Label htmlFor="rt-people">People in the meeting</Label>
          <Select id="rt-people" value={people} onChange={(e) => setPeople(e.target.value)} className="w-32">
            <option value="auto">Count them</option>
            {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => <option key={n} value={n}>{n}</option>)}
          </Select></div>
        <div className="flex justify-end gap-2">
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" disabled={busy || !model} onClick={async () => {
            setBusy(true);
            await run(() => api.retranscribe(m.id, model, people === "auto" ? null : Number(people)));
            setBusy(false);
            onOpenChange(false);
            onDone();
          }}>{busy && <Loader2 size={14} className="animate-spin" aria-hidden />} Transcribe again</Button>
        </div>
      </div>
    </Dialog>
  );
}

function SummaryBody({ m, seek }: { m: MeetingDetail; seek: (t: number) => void }) {
  const s = m.summary;
  if (!s) return null;
  const stamp = (k: string) => {
    const at = k.match(/^\[?(\d{1,2}:\d{2}(?::\d{2})?)\]?/);
    if (!at) return <span>{k}</span>;
    const parts = at[1].split(":").map(Number);
    const sec = parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : parts[0] * 60 + parts[1];
    return <><button className="tabular mr-1.5 shrink-0 text-xs font-semibold text-muted hover:text-ink" onClick={() => seek(sec)}>{at[1]}</button>
      <span>{k.slice(at[0].length).replace(/^[\s:\-–]+/, "")}</span></>;
  };
  return (
    <div className="space-y-4 text-sm">
      {s.outcome && <p className="rounded-xl bg-paper-2 px-3 py-2 leading-relaxed"><b>Outcome: </b>{s.outcome}</p>}
      <p className="leading-relaxed">{s.summary}</p>
      {s.sections?.length ? s.sections.map((sec) => (
        <div key={sec.title}><Label>{sec.title}</Label>
          {Array.isArray(sec.content)
            ? (sec.content.length ? <ul className="list-disc space-y-1 pl-5">{sec.content.map((x, i) => <li key={i}>{stamp(x)}</li>)}</ul>
              : <p className="text-muted">Nothing for this one.</p>)
            : <p className="leading-relaxed">{sec.content}</p>}
        </div>)) : (s.key_points?.length ?? 0) > 0 && (
        <div><Label>Key points</Label>
          <ul className="space-y-1">{s.key_points?.map((k, i) => <li key={i} className="flex">{stamp(k)}</li>)}</ul></div>)}
      {s.decisions.length > 0 && (<div><Label>Decisions</Label>
        <ul className="list-disc space-y-0.5 pl-5">{s.decisions.map((d, i) => <li key={i}>{d}</li>)}</ul></div>)}
      {(s.topics?.length ?? 0) > 0 && <div className="flex flex-wrap gap-1.5">{s.topics?.map((t) => <Badge key={t}>{t}</Badge>)}</div>}
      {s.template_error && <p className="text-xs text-[#8a3b2e]">The "{s.template_name}" format failed, so the standard one is shown: {s.template_error}</p>}
    </div>
  );
}

export function MeetingReview({ id, onDeleted, onShowInGraph, jumpTo }: {
  id: string; onDeleted: () => void; onShowInGraph: () => void; jumpTo?: { t: number; n: number } | null;
}) {
  const { run, meetingEvt } = useLive();
  const [data, setM] = useState<MeetingDetail | null>(null);
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [query, setQuery] = useState("");
  const [matchAt, setMatchAt] = useState(0);
  const [now, setNow] = useState(0);
  const [follow, setFollow] = useState(true);
  const [rate, setRate] = useState(1);
  const [count, setCount] = useState("auto");
  const [busy, setBusy] = useState<string | null>(null);
  const [side, setSide] = useState<Side>("summary");
  const [narrowTab, setNarrowTab] = useState<"transcript" | "side">("transcript");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [handoff, setHandoff] = useState(false);
  const [redo, setRedo] = useState(false);
  const [templates, setTemplates] = useState<SummaryTemplate[]>([]);
  const [copied, setCopied] = useState("");
  const [ratio, setRatio] = useState(() => Number(localStorage.getItem(RATIO_KEY)) || 0.55);
  const audio = useRef<HTMLAudioElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const split = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const lastScroll = useRef(0);

  const reload = useCallback(() => {
    void api.meeting(id).then((d) => { setM(d); setTitle(d.title); setNotes(d.notes ?? ""); }).catch(() => setM(null));
  }, [id]);
  useEffect(() => { reload(); }, [reload]);
  useEffect(() => { void api.templates().then((r) => setTemplates(r.templates)).catch(() => undefined); }, []);
  const liveProgress = meetingEvt.id === id && meetingEvt.status === "TRANSCRIBING" && meetingEvt.progress !== undefined;
  useEffect(() => { if (meetingEvt.id === id && !liveProgress) reload(); }, [meetingEvt, id, liveProgress, reload]);
  useEffect(() => { if (audio.current) audio.current.playbackRate = rate; }, [rate]);

  const names = useMemo(() => Object.fromEntries((data?.speakers ?? []).map((s) => [s.key, s.name.toLowerCase()])), [data]);
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !data) return [] as number[];
    return data.segments.map((s, i) => (s.text.toLowerCase().includes(q) || names[s.speaker_key]?.includes(q) ? i : -1)).filter((i) => i >= 0);
  }, [data, query, names]);

  const seek = useCallback((t: number) => {
    if (!audio.current) return;
    audio.current.currentTime = t;
    void audio.current.play();
  }, []);
  const scrollTo = useCallback((i: number) => {
    list.current?.children[i]?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, []);
  useEffect(() => { if (matches.length) scrollTo(matches[0]); }, [matches, scrollTo]);
  useEffect(() => { // a search hit from the list opens here at its time
    if (!jumpTo || !data) return;
    const i = data.segments.findIndex((s) => s.end_s > jumpTo.t);
    if (i >= 0) { scrollTo(i); if (audio.current) audio.current.currentTime = data.segments[i].start_s; }
  }, [jumpTo, data, scrollTo]);

  const playingIdx = useMemo(() => (data?.segments ?? []).findIndex((s) => now > 0 && now >= s.start_s && now < s.end_s), [data, now]);
  useEffect(() => { // follow along, unless the user scrolled the transcript in the last 4 s
    if (!follow || playingIdx < 0 || Date.now() - lastScroll.current < 4000) return;
    list.current?.children[playingIdx]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [playingIdx, follow]);

  useEffect(() => { // keyboard shortcuts while no field has the focus
    const key = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.ctrlKey || e.metaKey || e.altKey) return;
      const a = audio.current;
      if ([" ", "j", "l", "ArrowLeft", "ArrowRight", "/", "n", "N"].includes(e.key)) e.stopPropagation(); // not the app's Space/N
      if (e.key === " " && a) { e.preventDefault(); if (a.paused) void a.play(); else a.pause(); }
      else if ((e.key === "j" || e.key === "ArrowLeft") && a) a.currentTime = Math.max(0, a.currentTime - 5);
      else if ((e.key === "l" || e.key === "ArrowRight") && a) a.currentTime += 5;
      else if (e.key === "/") { e.preventDefault(); search.current?.focus(); }
      else if ((e.key === "n" || e.key === "N") && matches.length) {
        const next = (matchAt + (e.shiftKey ? matches.length - 1 : 1)) % matches.length;
        setMatchAt(next);
        scrollTo(matches[next]);
      }
    };
    window.addEventListener("keydown", key, true); // capture: runs before the app-wide shortcuts
    return () => window.removeEventListener("keydown", key, true);
  }, [matches, matchAt, scrollTo]);

  if (!data) return <Card><Empty>Loading…</Empty></Card>;
  const m: MeetingDetail = liveProgress ? { ...data, status: "TRANSCRIBING", progress: meetingEvt.progress ?? data.progress } : data;
  const act = async (k: string, fn: () => Promise<unknown>) => { setBusy(k); await run(fn); setBusy(null); reload(); };
  const ready = m.status === "READY";
  const summarizing = m.summary_status === "QUEUED" || m.summary_status === "SUMMARIZING";
  const part = meetingEvt.id === id && meetingEvt.summary_parts ? { part: meetingEvt.summary_part ?? 0, parts: meetingEvt.summary_parts } : null;
  const copy = async (what: string, text: string) => { if (await copyText(text)) { setCopied(what); window.setTimeout(() => setCopied(""), 1800); } };
  const tpl = m.summary?.template ?? m.summary_template ?? "pip";
  const openActions = (m.summary?.action_items ?? []).filter((a) => (a.status ?? "new") === "new" && !a.done).length;

  const drag = (e: React.PointerEvent) => {
    const el = split.current;
    if (!el) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const r = el.getBoundingClientRect();
      setRatio(Math.min(0.7, Math.max(0.35, (ev.clientX - r.left) / r.width)));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setRatio((x) => { localStorage.setItem(RATIO_KEY, String(x)); return x; });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const transcriptPane = (
    <Card aria-label="Transcript" className="flex min-h-0 flex-col p-3">
      <div className="mb-2 flex items-center gap-2">
        <h2 className="text-[15px] font-bold tracking-tight">Transcript</h2>
        <div className="relative ml-auto w-56">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
          <Input ref={search} aria-label="Search the transcript" placeholder="Search words or a speaker  ( / )" value={query}
            onChange={(e) => { setQuery(e.target.value); setMatchAt(0); }} className="h-8 pl-8"
            onKeyDown={(e) => { if (e.key === "Enter" && matches.length) { const n = (matchAt + (e.shiftKey ? matches.length - 1 : 1)) % matches.length; setMatchAt(n); scrollTo(matches[n]); } }} />
        </div>
        {query.trim() && <span className="tabular text-xs text-muted" role="status">{matches.length ? `${matchAt + 1}/${matches.length}` : "0"}</span>}
      </div>
      {m.segments.length === 0 ? <Empty>No speech was found in this recording.</Empty> : (
        <ol ref={list} onWheel={() => { lastScroll.current = Date.now(); }} onTouchMove={() => { lastScroll.current = Date.now(); }}
          className="min-h-0 flex-1 space-y-0.5 overflow-y-auto pr-1" style={{ maxHeight: "calc(100vh - 260px)" }}>
          {m.segments.map((s, i) => <SegmentRow key={`${s.id}:${s.text}`} m={m} seg={s} speakers={m.speakers} reload={reload} onSeek={seek}
            playing={i === playingIdx} hit={matches[matchAt] === i} />)}
        </ol>
      )}
    </Card>
  );

  const sidePane = (
    <Card aria-label="Summary and details" className="min-h-0 p-3">
      <div role="tablist" aria-label="Meeting details" className="mb-3 flex flex-wrap gap-1">
        {([["summary", "Summary"], ["actions", `Action items${openActions ? ` (${openActions})` : ""}`], ["speakers", `Speakers (${m.speakers.length})`],
          ["notes", "Notes"]] as const).map(([k, label]) => (
          <button key={k} role="tab" type="button" aria-selected={side === k} onClick={() => setSide(k)}
            className={cn("rounded-full px-3 py-1 text-sm font-semibold", side === k ? "bg-ink text-paper" : "text-ink-2 hover:bg-paper-2")}>{label}</button>))}
      </div>
      <div className="overflow-y-auto pr-1" style={{ maxHeight: "calc(100vh - 260px)" }}>
        {side === "summary" && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-44 flex-1"><Label htmlFor="mt-format">Format</Label>
                <Select id="mt-format" value={tpl} disabled={busy !== null || summarizing}
                  onChange={(e) => void act("format", () => api.setMeetingTemplate(m.id, e.target.value))}>
                  {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </Select></div>
              <Menu label={<><RefreshCw size={13} aria-hidden /> Make again</>} align="right" items={[
                { label: <span className="flex items-center gap-1.5"><Cpu size={13} /> On this PC</span>, hint: "Free and private",
                  disabled: busy !== null || summarizing, onSelect: () => void act("sum", () => api.summarizeMeeting(m.id, "local")) },
                { label: <span className="flex items-center gap-1.5"><Sparkles size={13} /> With Kimi</span>, hint: "Uses your AI budget",
                  disabled: busy !== null || summarizing, onSelect: () => void act("kimi", () => api.summarizeMeeting(m.id, "kimi")) },
                { label: <span className="flex items-center gap-1.5"><Bot size={13} /> With another AI</span>, hint: "Give it the transcript, upload its summary",
                  onSelect: () => setHandoff(true) }]} />
            </div>
            {summarizing && <p role="status" className="flex items-center gap-2 text-sm text-muted">
              <Loader2 size={14} className="animate-spin" aria-hidden />
              {m.summary_status === "QUEUED" ? "Waiting its turn (transcriptions and voice commands go first)…"
                : part ? `Summarising on this PC — step ${Math.min(part.part + 1, part.parts)} of ${part.parts}…` : "Summarising…"}</p>}
            {busy === "kimi" && <p role="status" className="text-sm text-muted">Asking Kimi…</p>}
            {m.summary_status === "FAILED" && m.summary_error && <p className="text-sm text-[#8a3b2e]">Summary failed: {m.summary_error}</p>}
            {m.summary ? <SummaryBody m={m} seek={seek} /> : !summarizing && <Empty>No summary yet. Summaries are made on this PC after each
              transcription (Settings › Meetings). Use <b>Make again</b> to make one now.</Empty>}
            {m.summary && <p className="text-xs text-muted">Summary by {m.summary_engine?.startsWith("local/") ? `this PC (${m.summary_engine.slice(6)})`
              : m.summary_engine?.startsWith("upload") ? "another AI (uploaded)" : m.summary_engine ?? "AI"}
              {m.vault_note && <> · in Obsidian: <span className="break-all">{m.vault_note}</span></>}</p>}
          </div>
        )}
        {side === "actions" && (m.summary?.action_items.length ? <ActionItems key={JSON.stringify(m.summary.action_items.map((a) => [a.status, a.due_date, a.due_time]))}
          m={m} onSeek={seek} reload={reload} /> : <Empty>No action items in this meeting{m.summary ? "" : " yet"}.</Empty>)}
        {side === "speakers" && (
          <div>
            <p className="mb-3 text-xs text-muted">Name a speaker once and PIP recognises that voice in later meetings. Wrong line? Change its speaker in the transcript.</p>
            <ul className="space-y-2">{m.speakers.map((sp) => <SpeakerRow key={`${sp.key}:${sp.name}`} m={m} sp={sp} reload={reload}
              others={m.speakers.filter((o) => o.key !== sp.key)} />)}</ul>
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
              <Button size="sm" variant="ghost" onClick={() => void act("add", () => api.addSpeaker(m.id))}><UserPlus size={14} aria-hidden /> Add a speaker</Button>
              <Label htmlFor="spk-count" className="mb-0 ml-auto normal-case">People</Label>
              <Select id="spk-count" value={count} onChange={(e) => setCount(e.target.value)} className="h-8 w-24 py-0">
                <option value="auto">Auto</option>{[1, 2, 3, 4, 5, 6, 7, 8].map((n) => <option key={n} value={n}>{n}</option>)}
              </Select>
              <Button size="sm" disabled={busy !== null} title="Re-run speaker detection (keeps the words)"
                onClick={() => void act("redo", () => api.rediarize(m.id, count === "auto" ? null : Number(count)))}>
                {busy === "redo" ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <RefreshCw size={14} aria-hidden />} Detect again</Button>
            </div>
          </div>
        )}
        {side === "notes" && (
          <div><Label htmlFor="mt-notes">Your notes</Label>
            <Textarea id="mt-notes" value={notes} className="min-h-48" placeholder="Anything to remember about this meeting…"
              onChange={(e) => setNotes(e.target.value)}
              onBlur={() => { if (notes !== (m.notes ?? "")) void act("notes", () => api.patchMeeting(m.id, { notes })); }} />
            <p className="mt-1 text-xs text-muted">Saved when you click elsewhere. Included in exports and the Obsidian note.</p></div>
        )}
      </div>
    </Card>
  );

  return (
    <div className="min-w-0 space-y-3">
      <Card aria-label="Meeting" className="p-4">
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <Input aria-label="Meeting title" value={title} className="h-auto border-transparent bg-transparent px-1 py-0.5 text-xl font-extrabold tracking-tight hover:border-line"
              onChange={(e) => setTitle(e.target.value)}
              onBlur={() => { if (title.trim() && title !== m.title) void act("title", () => api.patchMeeting(m.id, { title: title.trim() })); }} />
            <p className="mt-0.5 px-1 text-sm text-muted">{when(m)} · <span className="tabular">{clock(m.duration_s)}</span> · {SOURCE[m.source] ?? m.source}
              {m.gaps_s > 0 && ` · ${Math.round(m.gaps_s)} s lost to link drops`}</p>
          </div>
          {m.archived ? <Badge>Archived</Badge> : null}
          <StatusBadge m={m} />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Menu label={<><ClipboardCopy size={13} aria-hidden /> {copied ? `Copied ${copied}` : "Copy"}</>} items={[
            { label: "Summary", hint: "Outcome, summary, decisions, action items", disabled: !m.summary, onSelect: () => void copy("summary", summaryText(m)) },
            { label: "Transcript", hint: "With times and speaker names", disabled: !ready, onSelect: () => void copy("transcript", transcriptText(m)) },
            { label: "Action items", hint: "As a checklist", disabled: !m.summary?.action_items.length, onSelect: () => void copy("action items", actionsText(m)) }]} />
          <Menu label={<><Download size={13} aria-hidden /> Export</>} items={[
            ...(ready ? ([["md", "Markdown", "Obsidian-ready note"], ["txt", "Text", "Summary + transcript"], ["srt", "Subtitles (SRT)", "For a video"],
              ["json", "JSON", "Everything, for other programs"]] as const).map(([f, label, hint]) => ({ label, hint, href: api.meetingExportUrl(m.id, f), download: true })) : []),
            ...(m.status !== "RECORDING" ? [{ label: "Audio (WAV)", hint: "The recording", href: api.meetingAudioUrl(m.id, true), download: true }] : [])]} />
          <Button size="sm" disabled={!["READY", "FAILED"].includes(m.status)} onClick={() => setRedo(true)}
            title="Transcribe again, e.g. with a bigger model or another language"><RefreshCw size={13} aria-hidden /> Transcribe again</Button>
          <Button size="sm" variant="ghost" onClick={onShowInGraph} title="See who and what this meeting connects to"><Waypoints size={14} aria-hidden /> Graph</Button>
          <div className="ml-auto flex gap-2">
            <Button size="sm" disabled={m.status === "RECORDING"}
              title={m.archived ? "Bring it back into search, questions and the calendar" : "Keep it, but leave it out of search, questions, action lists and the calendar"}
              onClick={() => void act("archive", () => api.archiveMeeting(m.id, !m.archived))}>
              {m.archived ? <><ArchiveRestore size={14} aria-hidden /> Restore</> : <><Archive size={14} aria-hidden /> Archive</>}</Button>
            <Button size="sm" variant="danger" disabled={m.status === "RECORDING"} onClick={() => setConfirmDelete(true)}><Trash2 size={14} aria-hidden /> Delete</Button>
          </div>
        </div>
        {m.status === "TRANSCRIBING" && (
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-paper-2" role="progressbar" aria-label="Transcription progress"
            aria-valuenow={Math.round(m.progress * 100)} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-amber transition-[width] duration-700" style={{ width: `${m.progress * 100}%` }} />
          </div>)}
        {m.status === "FAILED" && <p className="mt-3 flex items-center gap-3 text-sm text-[#8a3b2e]">{m.error}
          <Button size="sm" onClick={() => void act("retry", () => api.retryMeeting(m.id))}>Try again</Button></p>}
      </Card>

      {m.status !== "RECORDING" && (
        <div className="sticky top-0 z-20 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-paper/95 px-3 py-2 backdrop-blur">
          <audio ref={audio} controls preload="metadata" className="h-9 min-w-64 flex-1" src={api.meetingAudioUrl(m.id)}
            onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)} aria-label="Meeting recording" />
          <Select aria-label="Playback speed" value={rate} onChange={(e) => setRate(Number(e.target.value))} className="h-8 w-20 py-0 text-xs">
            {[0.75, 1, 1.25, 1.5, 2].map((r) => <option key={r} value={r}>{r}×</option>)}
          </Select>
          <label className="flex items-center gap-1 text-xs text-muted"><input type="checkbox" aria-label="Follow along" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> Follow along</label>
          <span className="hidden items-center gap-1 text-xs text-muted xl:flex" title="Space play/pause · J/L back/ahead 5 s · / search · N next match">
            <Keyboard size={13} aria-hidden /> Space · J/L · / · N</span>
        </div>
      )}

      {ready && (
        <>
          <div className="flex gap-1 lg:hidden" role="tablist" aria-label="Review">
            {([["transcript", "Transcript"], ["side", "Summary & details"]] as const).map(([k, label]) => (
              <button key={k} role="tab" type="button" aria-selected={narrowTab === k} onClick={() => setNarrowTab(k)}
                className={cn("rounded-full px-3 py-1 text-sm font-semibold", narrowTab === k ? "bg-ink text-paper" : "text-ink-2 hover:bg-paper-2")}>{label}</button>))}
          </div>
          <div ref={split} className="flex min-h-0 flex-col gap-3 lg:flex-row lg:gap-0" style={{ "--tw": `${ratio * 100}%` } as CSSProperties}>
            <div className={cn("min-w-0 lg:block lg:w-[var(--tw)] lg:flex-none", narrowTab === "transcript" ? "block" : "hidden")}>{transcriptPane}</div>
            <div role="separator" aria-orientation="vertical" aria-label="Resize transcript and summary" tabIndex={0}
              aria-valuenow={Math.round(ratio * 100)} aria-valuemin={35} aria-valuemax={70}
              onPointerDown={drag} onKeyDown={(e) => {
                const d = e.key === "ArrowLeft" ? -0.05 : e.key === "ArrowRight" ? 0.05 : 0;
                if (d) { e.preventDefault(); const v = Math.min(0.7, Math.max(0.35, ratio + d)); setRatio(v); localStorage.setItem(RATIO_KEY, String(v)); }
              }}
              className="group hidden w-3 shrink-0 cursor-col-resize items-center justify-center lg:flex">
              <span className="h-12 w-1 rounded-full bg-line group-hover:bg-amber group-focus:bg-amber" />
            </div>
            <div className={cn("min-w-0 flex-1 lg:block", narrowTab === "side" ? "block" : "hidden")}>{sidePane}</div>
          </div>
        </>
      )}

      <SummaryHandoff meetingId={m.id} open={handoff} onOpenChange={setHandoff} onSaved={reload} />
      <RetranscribeDialog m={m} open={redo} onOpenChange={setRedo} onDone={reload} />
      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete} title="Delete this meeting?"
        description="The recording and its transcript are removed from this PC. This can't be undone.">
        <div className="flex justify-end gap-2">
          <Button onClick={() => setConfirmDelete(false)}>Keep it</Button>
          <Button variant="danger" onClick={async () => { setConfirmDelete(false); await run(() => api.deleteMeeting(m.id)); onDeleted(); }}>
            <Trash2 size={14} aria-hidden /> Delete</Button>
        </div>
      </Dialog>
    </div>
  );
}
