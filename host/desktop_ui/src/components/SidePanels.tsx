import { ArrowRight, CalendarArrowDown, CalendarArrowUp, Check, CircleParking, GripVertical, Loader2, Play, Users, X }
  from "lucide-react";
import { useState } from "react";
import type { DragEvent } from "react";
import { api } from "../api/client";
import { useLive } from "../api/live";
import type { FullState } from "../api/types";
import { cn, localTime, todayIso } from "../lib/utils";
import { Button } from "./ui/button";
import { Badge, Card, Empty, KindDot } from "./ui/primitives";

interface Row { id: string; title: string; when: string; kind: "task" | "reminder" | "alarm"; done: boolean }

function rowsFor(s: FullState, dayIso: string): Row[] {
  const rows: Row[] = [];
  for (const t of s.tasks) {
    if (t.target_date === dayIso) rows.push({ id: t.id, title: t.title, when: "", kind: "task", done: t.status === "COMPLETED" });
  }
  for (const r of s.reminders) {
    const d = new Date(r.due_utc);
    if (todayIsoOf(d) === dayIso) rows.push({ id: r.id, title: r.title, when: localTime(r.due_utc), kind: "reminder", done: !!r.done });
  }
  for (const a of s.alarms) {
    if (a.schedule_kind === "ONCE" && a.fire_utc && a.enabled && todayIsoOf(new Date(a.fire_utc)) === dayIso) {
      rows.push({ id: a.id, title: a.title, when: a.local_hhmm, kind: "alarm", done: false });
    }
  }
  return rows.sort((x, y) => Number(x.done) - Number(y.done) || (x.when || "99").localeCompare(y.when || "99"));
}

function todayIsoOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/* Drag and drop between Today, Tomorrow and Parked tangents (the row buttons do the same from the keyboard). */
const MIME = "application/x-pip-item";
type Dragged = { kind: Row["kind"] | "parked"; id: string; from: string };

function startDrag(e: DragEvent, item: Dragged) {
  e.dataTransfer.setData(MIME, JSON.stringify(item));
  e.dataTransfer.effectAllowed = "move";
}

function useDropZone(accept: (d: Dragged) => boolean, onDrop: (d: Dragged) => void) {
  const [over, setOver] = useState(false);
  const read = (e: DragEvent): Dragged | null => {
    try { return JSON.parse(e.dataTransfer.getData(MIME)) as Dragged; } catch { return null; }
  };
  return {
    over,
    props: {
      onDragOver: (e: DragEvent) => {
        if (!e.dataTransfer.types.includes(MIME)) return;
        e.preventDefault(); // the payload is only readable on drop: accept here, filter there
        e.dataTransfer.dropEffect = "move";
        setOver(true);
      },
      onDragLeave: () => setOver(false),
      onDrop: (e: DragEvent) => {
        e.preventDefault();
        setOver(false);
        const d = read(e);
        if (d && accept(d)) onDrop(d);
      },
    },
  };
}

export function DayPanel({ title, offset }: { title: string; offset: number }) {
  const { state, run } = useLive();
  const day = todayIso(offset);
  const drop = useDropZone((d) => d.from !== day && (d.kind !== "parked" || offset === 0),
    (d) => void run(() => (d.kind === "parked" ? api.promoteParked(d.id) : api.agendaMove(d.kind, d.id, day))));
  if (!state) return null;
  const rows = rowsFor(state, day);
  const other = offset === 0 ? todayIso(1) : todayIso(0);
  return (
    <Card aria-label={title} {...drop.props} className={cn(drop.over && "ring-2 ring-accent")}>
      <p className="eyebrow mb-2">{title} · {rows.length}</p>
      {rows.length === 0 ? <Empty>{drop.over ? "Drop it here." : "Nothing here. That's okay."}</Empty> : (
        <ul className="-mx-2.5 space-y-0.5">
          {rows.map((r) => {
            return (
              <li key={r.id} draggable={!r.done} onDragStart={(e) => startDrag(e, { kind: r.kind, id: r.id, from: day })}
                data-testid="agenda-row" title={r.done ? undefined : "Drag to Tomorrow, Today or Parked tangents"}
                className={cn("group flex items-center gap-3 rounded-lg px-2.5 py-2 hover:bg-paper",
                  !r.done && "cursor-grab active:cursor-grabbing")}>
                <span className="tabular w-11 shrink-0 text-xs text-muted">{r.when || "—"}</span>
                {r.done ? <Check size={14} aria-label="done" className="shrink-0 text-ok" /> : <KindDot kind={r.kind} />}
                <span className="sr-only">{r.kind}</span>
                <span className={cn("min-w-0 flex-1 text-sm text-ink-2 [overflow-wrap:anywhere]", r.done && "text-done line-through",
                  !r.done && "group-hover:text-ink")}>{r.title}</span>
                {state.active_task?.id === r.id && <Badge tone="accent">in focus</Badge>}
                <span className="flex shrink-0 items-center opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                {r.kind === "reminder" && !r.done && (
                  <Button size="sm" variant="ghost" aria-label={`Mark ${r.title} done`}
                    onClick={() => run(() => api.patchReminder(r.id, { done: true }))}><Check size={14} aria-hidden /></Button>
                )}
                {r.kind === "task" && !r.done && state.active_task?.id !== r.id && offset === 0 && (
                  <Button size="sm" variant="ghost" aria-label={`Focus on ${r.title}`} title="Start focus"
                    className="bg-accent-soft text-accent-ink hover:bg-accent-soft"
                    onClick={() => run(() => api.activateTask(r.id))}><Play size={14} aria-hidden /></Button>
                )}
                {!r.done && (
                  <Button size="sm" variant="ghost" aria-label={`Move ${r.title} to ${offset === 0 ? "tomorrow" : "today"}`}
                    title={offset === 0 ? "Move to tomorrow" : "Move to today"}
                    onClick={() => run(() => api.agendaMove(r.kind, r.id, other))}>
                    {offset === 0 ? <CalendarArrowDown size={14} aria-hidden /> : <CalendarArrowUp size={14} aria-hidden />}</Button>
                )}
                {!r.done && (
                  <Button size="sm" variant="ghost" aria-label={`Park ${r.title}`} title="Park for later"
                    onClick={() => run(() => api.agendaPark(r.kind, r.id))}><CircleParking size={14} aria-hidden /></Button>
                )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/* "From meeting 'Weekly sync' (owner: Ana): <the action item>" (meetings/service.py) -> a small meeting tag; the
   full item text only when it says more than the title. */
const FROM_MEETING = /^From meeting '(.+?)'((?: \([^)]*\))*): ([\s\S]*)$/;

function ParkedSource({ id, text, open, onToggle }: { id: string; text: string | null; open: boolean; onToggle: () => void }) {
  if (!text) return null;
  const m = FROM_MEETING.exec(text);
  const body = m ? m[3] : text;
  const long = body.length > 90;
  return (
    <>
      {m && <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted">
        <span className="inline-flex max-w-full items-center gap-1 truncate rounded-full bg-paper-2 px-2.5 py-0.5 text-[11px] text-ink-2">
          <Users size={11} aria-hidden /> from meeting · {m[1]}</span>
        {m[2] && <span>{m[2].trim().replaceAll(") (", " · ").replace(/^\(|\)$/g, "")}</span>}</p>}
      {(!m || open) && <p id={`src-${id}`} className={cn("mt-1 text-xs leading-snug text-muted [overflow-wrap:anywhere]",
        !open && "line-clamp-2")}>“{body}”</p>}
      {(m || long) && (
        <button type="button" className="mt-0.5 text-xs font-semibold text-accent-ink hover:underline"
          aria-expanded={open} aria-controls={`src-${id}`} onClick={onToggle}>
          {open ? "Show less" : m ? "Show the full item" : "Show all"}</button>
      )}
    </>
  );
}

export function ParkedPanel() {
  const { state, run } = useLive();
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const drop = useDropZone((d) => d.kind !== "parked", (d) => {
    const kind = d.kind;
    if (kind !== "parked") void run(() => api.agendaPark(kind, d.id));
  });
  if (!state) return null;
  const promote = async (id: string) => {
    setBusy(id);
    await run(() => api.promoteParked(id)); // a thought is broken into steps by Kimi (~20-40 s)
    setBusy(null);
  };
  return (
    <Card aria-label="Parked tangents" {...drop.props} className={cn(drop.over && "ring-2 ring-accent")}>
      <p className="eyebrow mb-2 flex justify-between"><span>Parked · {state.parked.length}</span>
        <span className="normal-case tracking-normal font-normal">safe for later</span></p>
      {state.parked.length === 0 ? <Empty>{drop.over ? "Drop it here - it waits safely."
        : "No tangents parked. Your lane is clear. Drag anything here to park it."}</Empty> : (
        <ul className="space-y-2">
          {state.parked.map((p) => (
            <li key={p.id} draggable onDragStart={(e) => startDrag(e, { kind: "parked", id: p.id, from: "parked" })}
              title="Drag onto Today to start it" data-testid="parked-row"
              className="group flex cursor-grab items-start gap-2 rounded-lg border border-dashed border-line-strong px-3 py-2.5
                hover:border-solid hover:bg-paper">
              <GripVertical size={14} aria-hidden className="-ml-1.5 mt-1 shrink-0 text-line-strong group-hover:text-muted" />
              <div className="min-w-0 flex-1">
                {/* The whole title wraps (meeting action items are long sentences); the source note folds open. */}
                <p className="text-sm leading-snug text-ink [overflow-wrap:anywhere]">{p.title}</p>
                <ParkedSource id={p.id} text={p.source_text} open={open === p.id} onToggle={() => setOpen(open === p.id ? null : p.id)} />
                {/* hover action: into Today (a parked task resumes with its steps; a thought is planned by Kimi first) */}
                <div className={cn("mt-1.5 flex items-center gap-1 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100",
                  busy === p.id ? "opacity-100" : "opacity-0")}>
                  <button type="button" disabled={busy !== null} onClick={() => void promote(p.id)}
                    title={p.task_id ? "Carries on where you left off" : "Kimi breaks it into concrete steps"}
                    aria-label={p.task_id ? `Resume ${p.title} today` : `Move ${p.title} to today`}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-accent-ink hover:underline disabled:opacity-50">
                    {busy === p.id ? <><Loader2 size={13} className="animate-spin" aria-hidden /> Planning…</>
                      : <>Move to today <ArrowRight size={13} aria-hidden /></>}</button>
                </div>
              </div>
              <Button size="sm" variant="ghost" className="-mr-1.5 h-7 px-2 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
                onClick={() => run(() => api.dismissParked(p.id))} aria-label={`Let go of ${p.title}`}><X size={14} aria-hidden /></Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
