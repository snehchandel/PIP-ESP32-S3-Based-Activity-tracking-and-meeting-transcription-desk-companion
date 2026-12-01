import { Archive, ArchiveRestore, Bot, Check, ClipboardCopy, Cpu, Download, FolderOpen, LayoutTemplate, Loader2, MoreHorizontal,
  Pencil, RefreshCw, Scissors, Search, Sparkles, Trash2, UserPlus, Users, Waypoints } from "lucide-react";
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
import { Badge, Empty, Input, Label, Select, Textarea } from "./ui/primitives";

/* One meeting, laid out like a document editor: the transcript on the left (its own toolbar, the recording, and a box
   for context the AI should know), the summary on the right as a page (toolbar: Generate note, AI model, Template,
   Copy, Export). The divider can be dragged. Keyboard: Space play/pause, J / L back / ahead 5 s, / search the
   transcript, N / Shift+N next / previous match. */

const SOURCE: Record<string, string> = { DEVICE: "recorded on PIP", IMPORT: "imported", PC: "recorded on this PC",
  PHONE: "recorded on a phone", APP: "recorded by an app" };
const RATIO_KEY = "pip.review.ratio";
type Engine = "local" | "kimi" | "other";
const ENGINES: Record<Engine, string> = { local: "On this PC", kimi: "Kimi", other: "Another AI" };

export function StatusBadge({ m }: { m: { status: string; progress: number } }) {
  if (m.status === "RECORDING") return <Badge tone="amber"><span className="h-2 w-2 animate-pulse rounded-full bg-[#c0392b]" />Recording</Badge>;
  if (m.status === "TRANSCRIBING") return <Badge tone="amber"><Loader2 size={11} className="animate-spin" aria-hidden />Transcribing {Math.round(m.progress * 100)}%</Badge>;
  if (m.status === "QUEUED") return <Badge>Waiting to transcribe</Badge>;
  if (m.status === "FAILED") return <Badge className="border-[#e7c2b8] bg-[#fbeee9] text-[#8a3b2e]">Failed</Badge>;
  return <Badge tone="sage">Ready</Badge>;
}

function ToolButton({ children, ...p }: React.ComponentProps<typeof Button>) {
  return <Button size="sm" variant="outline" {...p}>{children}</Button>;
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
    <li className={cn("group grid grid-cols-[46px_minmax(0,1fr)] items-start gap-x-2 rounded-lg px-2 py-2 [content-visibility:auto] [contain-intrinsic-size:auto_60px]",
      playing ? "bg-amber-soft/70" : hit ? "bg-[#fff4c2]" : "hover:bg-paper-2/60")} data-testid="segment">
      <button className="tabular pt-1 text-left text-[11px] text-muted hover:text-ink" onClick={() => onSeek(seg.start_s)}
        aria-label={`Play from ${clock(seg.start_s)}`}>[{clock(seg.start_s)}]</button>
      <div className="min-w-0">
        <select aria-label="Speaker of this line" value={seg.speaker_key}
          className="-ml-1 h-6 max-w-full rounded-md border border-transparent bg-transparent px-1 text-xs font-bold hover:border-line focus:border-amber"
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
          <p className="flex gap-1 text-[15px] leading-relaxed">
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

/** The recording ran on after the meeting ended: keep only the part up to a time the user picks. */
function CutDialog({ m, at, open, onOpenChange, onDone }: { m: MeetingDetail; at: number; open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const { run } = useLive();
  const split = (sec: number) => { const s = Math.max(0, Math.floor(sec)); return [String(Math.floor(s / 3600)), String(Math.floor(s / 60) % 60), String(s % 60)]; };
  const [hms, setHms] = useState(() => split(at > 0 ? at : m.duration_s)); // mounted on open: starts at the playback position
  const [busy, setBusy] = useState(false);
  const set = (sec: number) => setHms(split(sec));
  const [h, mi, s] = hms.map((x) => Number(x) || 0);
  const sec = h * 3600 + mi * 60 + s;
  const ok = sec >= 1 && sec <= m.duration_s - 1;
  const last = [...m.segments].reverse().find((x) => x.start_s < sec);
  const dropped = m.segments.filter((x) => x.start_s >= sec).length;
  const field = (i: number, label: string, max: number) => (
    <label className="flex items-center gap-1 text-sm text-muted">
      <Input aria-label={label} type="number" min={0} max={max} value={hms[i]} className="h-9 w-16 text-center tabular"
        onChange={(e) => setHms((v) => v.map((x, j) => (j === i ? e.target.value : x)))} />{label[0]}
    </label>);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Cut the recording"
      description="The meeting ended before the recording did? Keep only the part up to this time. The lines after it are removed and the note is written again; names you gave stay. The cut-off audio is kept, so you can put it back.">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold">The meeting ended at</span>
          {field(0, "hours", 23)}{field(1, "minutes", 59)}{field(2, "seconds", 59)}
          {at > 0 && <Button size="sm" variant="ghost" onClick={() => set(at)}>Use the playback position ({clock(at)})</Button>}
        </div>
        <p className="text-sm tabular" role="status">{ok
          ? <>Keeps <b>{clock(sec)}</b> of {clock(m.duration_s)} and cuts off the last <b>{clock(m.duration_s - sec)}</b>{m.segments.length > 0 && <> ({dropped} {dropped === 1 ? "line" : "lines"})</>}.</>
          : <span className="text-[#8a3b2e]">Pick a time between 0:01 and {clock(m.duration_s - 1)}.</span>}</p>
        {ok && last && <p className="rounded-lg bg-paper-2 px-3 py-2 text-sm"><span className="text-xs text-muted">Last line kept · [{clock(last.start_s)}]</span><br />{last.text}</p>}
        <div className="flex justify-end gap-2">
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" disabled={busy || !ok} onClick={async () => {
            setBusy(true);
            await run(() => api.cutMeeting(m.id, sec));
            setBusy(false);
            onOpenChange(false);
            onDone();
          }}>{busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Scissors size={14} aria-hidden />} Cut here</Button>
        </div>
      </div>
    </Dialog>
  );
}

function SpeakersDialog({ m, open, onOpenChange, reload }: { m: MeetingDetail; open: boolean; onOpenChange: (o: boolean) => void; reload: () => void }) {
  const { run } = useLive();
  const [count, setCount] = useState("auto");
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Speakers"
      description="Name a speaker once and PIP recognises that voice in later meetings. Wrong line? Change its speaker in the transcript.">
      <ul className="max-h-[50vh] space-y-2 overflow-y-auto">{m.speakers.map((sp) => <SpeakerRow key={`${sp.key}:${sp.name}`} m={m} sp={sp} reload={reload}
        others={m.speakers.filter((o) => o.key !== sp.key)} />)}</ul>
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
        <Button size="sm" variant="ghost" onClick={async () => { await run(() => api.addSpeaker(m.id)); reload(); }}><UserPlus size={14} aria-hidden /> Add a speaker</Button>
        <Label htmlFor="spk-count" className="mb-0 ml-auto normal-case">People</Label>
        <Select id="spk-count" value={count} onChange={(e) => setCount(e.target.value)} className="h-8 w-24 py-0">
          <option value="auto">Auto</option>{[1, 2, 3, 4, 5, 6, 7, 8].map((n) => <option key={n} value={n}>{n}</option>)}
        </Select>
        <Button size="sm" disabled={busy} title="Re-run speaker detection (keeps the words)" onClick={async () => {
          setBusy(true);
          await run(() => api.rediarize(m.id, count === "auto" ? null : Number(count)));
          setBusy(false);
          reload();
        }}>{busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <RefreshCw size={14} aria-hidden />} Detect again</Button>
      </div>
    </Dialog>
  );
}

function stamp(k: string, seek: (t: number) => void) {
  const at = k.match(/^\[?(\d{1,2}:\d{2}(?::\d{2})?)\]?/);
  if (!at) return <span>{k}</span>;
  const p = at[1].split(":").map(Number);
  const sec = p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1];
  return <><button className="tabular mr-1.5 text-xs text-muted hover:text-ink" onClick={() => seek(sec)}>[{at[1]}]</button>
    <span>{k.slice(at[0].length).replace(/^[\s:\-–]+/, "")}</span></>;
}

function H({ children }: { children: string }) {
  return <h3 className="mb-1.5 mt-5 text-base font-bold">{children}</h3>;
}

/** The summary as a page: Summary, sections of the chosen format (or key points), decisions, action items. */
function SummaryDoc({ m, seek, reload }: { m: MeetingDetail; seek: (t: number) => void; reload: () => void }) {
  const s = m.summary;
  const [triage, setTriage] = useState(false);
  if (!s) return null;
  const toSec = (at?: string | null) => { const x = at?.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/); return x ? Number(x[1] ?? 0) * 3600 + Number(x[2]) * 60 + Number(x[3]) : null; };
  return (
    <article className="text-[15px] leading-relaxed">
      <p><b>Summary</b> {s.summary}</p>
      {s.outcome && <p className="mt-2 rounded-lg bg-paper-2 px-3 py-2 text-sm"><b>Outcome:</b> {s.outcome}</p>}
      {s.sections?.length ? s.sections.map((sec) => (
        <section key={sec.title}><H>{sec.title}</H>
          {Array.isArray(sec.content) ? (sec.content.length ? <ul className="list-disc space-y-1 pl-5">{sec.content.map((x, i) => <li key={i}>{stamp(x, seek)}</li>)}</ul>
            : <p className="text-muted">Nothing for this one.</p>) : <p>{sec.content}</p>}
        </section>)) : (s.key_points?.length ?? 0) > 0 && <section><H>Key points</H>
          <ul className="list-disc space-y-1 pl-5">{s.key_points?.map((k, i) => <li key={i}>{stamp(k, seek)}</li>)}</ul></section>}
      <H>Key decisions</H>
      {s.decisions.length ? <ul className="list-disc space-y-0.5 pl-5">{s.decisions.map((d, i) => <li key={i}>{d}</li>)}</ul> : <p className="text-muted">None recorded.</p>}
      <div className="mt-5 flex items-center gap-2"><h3 className="text-base font-bold">Action items</h3>
        {s.action_items.length > 0 && <Button size="sm" variant={triage ? "primary" : "ghost"} className="ml-auto" onClick={() => setTriage((t) => !t)}>
          {triage ? "Done planning" : "Plan these…"}</Button>}</div>
      {s.action_items.length === 0 ? <p className="text-muted">None.</p> : triage
        ? <div className="mt-2"><ActionItems key={JSON.stringify(s.action_items.map((a) => [a.status, a.due_date, a.due_time]))} m={m} onSeek={seek} reload={reload} /></div>
        : <div className="mt-2 overflow-x-auto rounded-xl border border-line">
          <table className="w-full text-left text-sm">
            <thead className="bg-paper-2/60 text-xs uppercase tracking-wide text-muted"><tr>
              <th className="px-3 py-2 font-semibold">Owner</th><th className="px-3 py-2 font-semibold">Task</th>
              <th className="px-3 py-2 font-semibold">Due</th><th className="px-3 py-2 font-semibold">Said at</th></tr></thead>
            <tbody>{s.action_items.map((a, i) => {
              const t = toSec(a.said_at);
              return (
                <tr key={i} className="border-t border-line align-top">
                  <td className="px-3 py-2 font-semibold">{a.owner ?? "—"}{a.mine && <Badge tone="sage" className="ml-1">you</Badge>}</td>
                  <td className="px-3 py-2">{a.task}{a.status && a.status !== "new" && <Badge className="ml-1">{a.status === "dismissed" ? "not for me" : a.status}</Badge>}</td>
                  <td className="px-3 py-2 text-muted">{a.due_date ?? a.due ?? "—"}</td>
                  <td className="px-3 py-2">{t !== null ? <button className="tabular text-xs text-muted hover:text-ink" onClick={() => seek(t)}>[{a.said_at}]</button> : "—"}</td>
                </tr>);
            })}</tbody>
          </table></div>}
      {(s.topics?.length ?? 0) > 0 && <div className="mt-5 flex flex-wrap gap-1.5">{s.topics?.map((t) => <Badge key={t}>{t}</Badge>)}</div>}
      {s.template_error && <p className="mt-3 text-xs text-[#8a3b2e]">The "{s.template_name}" format failed, so the standard one is shown: {s.template_error}</p>}
      <p className="mt-5 text-xs text-muted">Summary by {m.summary_engine?.startsWith("local/") ? `this PC (${m.summary_engine.slice(6)})`
        : m.summary_engine?.startsWith("upload") ? "another AI (uploaded)" : m.summary_engine ?? "AI"}
        {m.vault_note && <> · in Obsidian: <span className="break-all">{m.vault_note}</span></>}</p>
    </article>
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
  const [busy, setBusy] = useState<string | null>(null);
  const [engine, setEngine] = useState<Engine>("local");
  const [pane, setPane] = useState<"transcript" | "summary">("transcript");
  const [dlg, setDlg] = useState<"" | "delete" | "handoff" | "redo" | "speakers" | "cut">("");
  const [templates, setTemplates] = useState<SummaryTemplate[]>([]);
  const [copied, setCopied] = useState("");
  const [ratio, setRatio] = useState(() => Number(localStorage.getItem(RATIO_KEY)) || 0.42);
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
  const scrollTo = useCallback((i: number) => { list.current?.children[i]?.scrollIntoView({ block: "center", behavior: "smooth" }); }, []);
  useEffect(() => { if (matches.length) scrollTo(matches[0]); }, [matches, scrollTo]);
  useEffect(() => {
    if (!jumpTo || !data) return;
    const i = data.segments.findIndex((s) => s.end_s > jumpTo.t);
    if (i >= 0) { scrollTo(i); if (audio.current) audio.current.currentTime = data.segments[i].start_s; }
  }, [jumpTo, data, scrollTo]);
  const playingIdx = useMemo(() => (data?.segments ?? []).findIndex((s) => now > 0 && now >= s.start_s && now < s.end_s), [data, now]);
  useEffect(() => {
    if (!follow || playingIdx < 0 || Date.now() - lastScroll.current < 4000) return;
    list.current?.children[playingIdx]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [playingIdx, follow]);
  useEffect(() => {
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

  if (!data) return <div className="p-6"><Empty>Loading…</Empty></div>;
  const m: MeetingDetail = liveProgress ? { ...data, status: "TRANSCRIBING", progress: meetingEvt.progress ?? data.progress } : data;
  const act = async (k: string, fn: () => Promise<unknown>) => { setBusy(k); await run(fn); setBusy(null); reload(); };
  const ready = m.status === "READY";
  const summarizing = m.summary_status === "QUEUED" || m.summary_status === "SUMMARIZING";
  const part = meetingEvt.id === id && meetingEvt.summary_parts ? { part: meetingEvt.summary_part ?? 0, parts: meetingEvt.summary_parts } : null;
  const copy = async (what: string, text: string) => { if (await copyText(text)) { setCopied(what); window.setTimeout(() => setCopied(""), 1800); } };
  const tpl = m.summary?.template ?? m.summary_template ?? "pip";
  const generate = () => {
    if (engine === "other") { setDlg("handoff"); return; }
    void act(engine, () => api.summarizeMeeting(m.id, engine));
  };
  const drag = (e: React.PointerEvent) => {
    const el = split.current;
    if (!el) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => { const r = el.getBoundingClientRect(); setRatio(Math.min(0.62, Math.max(0.3, (ev.clientX - r.left) / r.width))); };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setRatio((x) => { localStorage.setItem(RATIO_KEY, String(x)); return x; });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const paneH = "h-[calc(100vh-210px)] min-h-[420px]";

  const transcriptPane = (
    <section aria-label="Transcript" className={cn("flex min-w-0 flex-col", paneH)}>
      <div className="flex flex-wrap items-center justify-center gap-1.5 border-b border-line pb-2">
        <Menu label={<><ClipboardCopy size={13} aria-hidden /> {copied === "transcript" ? "Copied" : "Copy"}</>} items={[
          { label: "Transcript", hint: "With times and speaker names", disabled: !ready, onSelect: () => void copy("transcript", transcriptText(m)) }]} />
        <Menu label={<><FolderOpen size={13} aria-hidden /> Recording</>} items={[
          { label: "Show in folder", hint: "Open the folder with the audio file", onSelect: () => void run(() => api.openFolder(m.id)) },
          { label: "Download audio (WAV)", href: api.meetingAudioUrl(m.id, true), download: true },
          { label: "Transcribe again…", hint: "Another speech model or language", disabled: !["READY", "FAILED"].includes(m.status), onSelect: () => setDlg("redo") },
          { label: <span className="flex items-center gap-1.5"><Scissors size={13} /> Cut the recording at…</span>, hint: "The meeting ended before the recording did",
            disabled: !["READY", "FAILED"].includes(m.status), onSelect: () => setDlg("cut") },
          ...((m.cut_s ?? 0) > 0 ? [{ label: `Put the cut part back (${clock(m.cut_s ?? 0)})`, hint: "Transcribes the whole recording again",
            disabled: !["READY", "FAILED"].includes(m.status), onSelect: () => void act("uncut", () => api.uncutMeeting(m.id)) }] : [])]} />
        <ToolButton onClick={() => setDlg("speakers")} disabled={!ready}><Users size={13} aria-hidden /> Speakers ({m.speakers.length})</ToolButton>
        <div className="relative ml-auto w-44">
          <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
          <Input ref={search} aria-label="Search the transcript" placeholder="Search  ( / )" value={query} className="h-8 pl-7 text-xs"
            onChange={(e) => { setQuery(e.target.value); setMatchAt(0); }}
            onKeyDown={(e) => { if (e.key === "Enter" && matches.length) { const n = (matchAt + (e.shiftKey ? matches.length - 1 : 1)) % matches.length; setMatchAt(n); scrollTo(matches[n]); } }} />
        </div>
        {query.trim() && <span className="tabular text-xs text-muted" role="status">{matches.length ? `${matchAt + 1}/${matches.length}` : "0"}</span>}
      </div>
      {m.status !== "RECORDING" && (
        <div className="flex items-center gap-2 border-b border-line py-2">
          <audio ref={audio} controls preload="metadata" className="h-8 min-w-0 flex-1" src={api.meetingAudioUrl(m.id)}
            onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)} aria-label="Meeting recording" />
          <Select aria-label="Playback speed" value={rate} onChange={(e) => setRate(Number(e.target.value))} className="h-8 w-16 py-0 text-xs">
            {[0.75, 1, 1.25, 1.5, 2].map((r) => <option key={r} value={r}>{r}×</option>)}
          </Select>
          <label className="flex items-center gap-1 text-xs text-muted" title="Scroll the transcript with the audio">
            <input type="checkbox" aria-label="Follow along" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> Follow</label>
        </div>)}
      {!ready ? <div className="flex-1 p-4 text-sm text-muted">{m.status === "TRANSCRIBING" ? "Transcribing… the transcript appears here when it's done."
        : m.status === "RECORDING" ? "Recording… the transcript appears here after the meeting." : m.status === "FAILED" ? m.error : "Waiting to transcribe…"}</div>
        : m.segments.length === 0 ? <div className="flex-1 p-4"><Empty>No speech was found in this recording.</Empty></div> : (
          <ol ref={list} onWheel={() => { lastScroll.current = Date.now(); }} onTouchMove={() => { lastScroll.current = Date.now(); }}
            className="min-h-0 flex-1 space-y-0.5 overflow-y-auto py-2 pr-1">
            {m.segments.map((s, i) => <SegmentRow key={`${s.id}:${s.text}`} m={m} seg={s} speakers={m.speakers} reload={reload} onSeek={seek}
              playing={i === playingIdx} hit={matches[matchAt] === i} />)}
          </ol>)}
      <div className="border-t border-line pt-2">
        <Textarea aria-label="Context for the AI summary" value={notes} className="min-h-16 resize-none text-sm"
          placeholder="Add context for the AI summary: who was there, what the meeting was for… (also kept as your notes)"
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => { if (notes !== (m.notes ?? "")) void act("notes", () => api.patchMeeting(m.id, { notes })); }} />
      </div>
    </section>
  );

  const summaryPane = (
    <section aria-label="Summary" className={cn("flex min-w-0 flex-col", paneH)}>
      <div className="flex flex-wrap items-center gap-1.5 border-b border-line pb-2">
        <Button size="sm" variant="primary" disabled={!ready || busy !== null || summarizing} onClick={generate}>
          {busy === "local" || busy === "kimi" ? <Loader2 size={13} className="animate-spin" aria-hidden /> : <Sparkles size={13} aria-hidden />}
          {m.summary ? "Generate again" : "Generate note"}</Button>
        <Menu label={<>{engine === "local" ? <Cpu size={13} aria-hidden /> : <Bot size={13} aria-hidden />} {ENGINES[engine]}</>} items={[
          { label: <span className="flex items-center gap-1.5">{engine === "local" && <Check size={12} />}On this PC</span>, hint: "Free and private (default)", onSelect: () => setEngine("local") },
          { label: <span className="flex items-center gap-1.5">{engine === "kimi" && <Check size={12} />}Kimi</span>, hint: "Uses your AI budget", onSelect: () => setEngine("kimi") },
          { label: <span className="flex items-center gap-1.5">{engine === "other" && <Check size={12} />}Another AI</span>, hint: "Give it the transcript, paste its summary", onSelect: () => setEngine("other") }]} />
        <Menu label={<><LayoutTemplate size={13} aria-hidden /> {templates.find((t) => t.id === tpl)?.name ?? "Template"}</>} items={templates.map((t) => ({
          label: <span className="flex items-center gap-1.5">{t.id === tpl && <Check size={12} />}{t.name}</span>, hint: t.description,
          disabled: busy !== null || summarizing,
          onSelect: () => void act("format", () => m.summary ? api.setMeetingTemplate(m.id, t.id) : api.setMeetingTemplate(m.id, t.id)) }))} />
        <div className="ml-auto flex gap-1.5">
          <Menu align="right" label={<><ClipboardCopy size={13} aria-hidden /> {copied && copied !== "transcript" ? "Copied" : "Copy"}</>} items={[
            { label: "Summary", hint: "Everything on this page", disabled: !m.summary, onSelect: () => void copy("summary", summaryText(m)) },
            { label: "Action items", hint: "As a checklist", disabled: !m.summary?.action_items.length, onSelect: () => void copy("actions", actionsText(m)) }]} />
          <Menu align="right" label={<><Download size={13} aria-hidden /> Export</>} items={ready ? ([["md", "Markdown", "Obsidian-ready note"], ["txt", "Text", "Summary + transcript"],
            ["srt", "Subtitles (SRT)", "For a video"], ["json", "JSON", "Everything, for other programs"]] as const).map(([f, label, hint]) => ({ label, hint, href: api.meetingExportUrl(m.id, f), download: true })) : []} />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1 py-4">
        {summarizing && <p role="status" className="mb-3 flex items-center gap-2 text-sm text-muted"><Loader2 size={14} className="animate-spin" aria-hidden />
          {m.summary_status === "QUEUED" ? "Waiting its turn (transcriptions and voice commands go first)…"
            : part ? `Writing the note on this PC — step ${Math.min(part.part + 1, part.parts)} of ${part.parts}…` : "Writing the note…"}</p>}
        {busy === "kimi" && <p role="status" className="mb-3 text-sm text-muted">Asking Kimi…</p>}
        {m.summary_status === "FAILED" && m.summary_error && <p className="mb-3 text-sm text-[#8a3b2e]">The note couldn't be made: {m.summary_error}</p>}
        {m.summary ? <SummaryDoc m={m} seek={seek} reload={reload} /> : !summarizing && <Empty>{ready
          ? "No note yet. Press Generate note - it's written on this PC (pick another AI in the menu next to it)."
          : "The note is written after the transcript is ready."}</Empty>}
      </div>
    </section>
  );

  return (
    <div className="min-w-0">
      <div className="mb-3 flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <Input aria-label="Meeting title" value={title} className="h-auto border-transparent bg-transparent px-1 py-0.5 text-xl font-extrabold tracking-tight hover:border-line"
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => { if (title.trim() && title !== m.title) void act("title", () => api.patchMeeting(m.id, { title: title.trim() })); }} />
          <p className="px-1 text-sm text-muted">{when(m)} · <span className="tabular">{clock(m.duration_s)}</span>{(m.cut_s ?? 0) > 0 && <> (cut; {clock(m.cut_s ?? 0)} set aside)</>} · {SOURCE[m.source] ?? m.source}
            {m.gaps_s > 0 && ` · ${Math.round(m.gaps_s)} s lost to link drops`}</p>
        </div>
        {m.archived ? <Badge>Archived</Badge> : null}
        <StatusBadge m={m} />
        <Menu align="right" label={<><MoreHorizontal size={14} aria-hidden /><span className="sr-only">More</span></>} items={[
          { label: <span className="flex items-center gap-1.5"><Waypoints size={13} /> Show in graph</span>, onSelect: onShowInGraph },
          { label: <span className="flex items-center gap-1.5">{m.archived ? <ArchiveRestore size={13} /> : <Archive size={13} />} {m.archived ? "Restore" : "Archive"}</span>,
            hint: m.archived ? "Back into search and the calendar" : "Keep it, but out of search and the calendar", disabled: m.status === "RECORDING",
            onSelect: () => void act("archive", () => api.archiveMeeting(m.id, !m.archived)) },
          { label: <span className="flex items-center gap-1.5 text-[#8a3b2e]"><Trash2 size={13} /> Delete</span>, disabled: m.status === "RECORDING", onSelect: () => setDlg("delete") }]} />
      </div>
      {m.status === "TRANSCRIBING" && (
        <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-paper-2" role="progressbar" aria-label="Transcription progress"
          aria-valuenow={Math.round(m.progress * 100)} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-amber transition-[width] duration-700" style={{ width: `${m.progress * 100}%` }} /></div>)}
      {m.status === "FAILED" && <p className="mb-3 flex items-center gap-3 text-sm text-[#8a3b2e]">{m.error}
        <Button size="sm" onClick={() => void act("retry", () => api.retryMeeting(m.id))}>Try again</Button></p>}

      <div className="mb-2 flex gap-1 lg:hidden" role="tablist" aria-label="Review">
        {([["transcript", "Transcript"], ["summary", "Note"]] as const).map(([k, label]) => (
          <button key={k} role="tab" type="button" aria-selected={pane === k} onClick={() => setPane(k)}
            className={cn("rounded-full px-3 py-1 text-sm font-semibold", pane === k ? "bg-ink text-paper" : "text-ink-2 hover:bg-paper-2")}>{label}</button>))}
      </div>
      <div ref={split} className="flex min-h-0 rounded-2xl border border-line bg-white/80 p-3 lg:gap-0" style={{ "--tw": `${ratio * 100}%` } as CSSProperties}>
        <div className={cn("min-w-0 flex-1 lg:block lg:w-[var(--tw)] lg:flex-none", pane === "transcript" ? "block" : "hidden")}>{transcriptPane}</div>
        <div role="separator" aria-orientation="vertical" aria-label="Resize transcript and note" tabIndex={0}
          aria-valuenow={Math.round(ratio * 100)} aria-valuemin={30} aria-valuemax={62} onPointerDown={drag}
          onKeyDown={(e) => {
            const d = e.key === "ArrowLeft" ? -0.04 : e.key === "ArrowRight" ? 0.04 : 0;
            if (d) { e.preventDefault(); const v = Math.min(0.62, Math.max(0.3, ratio + d)); setRatio(v); localStorage.setItem(RATIO_KEY, String(v)); }
          }}
          className="group mx-1 hidden w-3 shrink-0 cursor-col-resize items-center justify-center border-x border-transparent lg:flex">
          <span className="h-full w-px bg-line group-hover:bg-amber group-focus:bg-amber" />
        </div>
        <div className={cn("min-w-0 flex-1 lg:block lg:pl-2", pane === "summary" ? "block" : "hidden")}>{summaryPane}</div>
      </div>

      <SummaryHandoff meetingId={m.id} open={dlg === "handoff"} onOpenChange={(o) => setDlg(o ? "handoff" : "")} onSaved={reload} />
      <RetranscribeDialog m={m} open={dlg === "redo"} onOpenChange={(o) => setDlg(o ? "redo" : "")} onDone={reload} />
      {dlg === "cut" && <CutDialog m={m} at={now} open onOpenChange={(o) => setDlg(o ? "cut" : "")} onDone={reload} />}
      <SpeakersDialog m={m} open={dlg === "speakers"} onOpenChange={(o) => setDlg(o ? "speakers" : "")} reload={reload} />
      <Dialog open={dlg === "delete"} onOpenChange={(o) => setDlg(o ? "delete" : "")} title="Delete this meeting?"
        description="The recording and its transcript are removed from this PC. This can't be undone.">
        <div className="flex justify-end gap-2">
          <Button onClick={() => setDlg("")}>Keep it</Button>
          <Button variant="danger" onClick={async () => { setDlg(""); await run(() => api.deleteMeeting(m.id)); onDeleted(); }}>
            <Trash2 size={14} aria-hidden /> Delete</Button>
        </div>
      </Dialog>
    </div>
  );
}
