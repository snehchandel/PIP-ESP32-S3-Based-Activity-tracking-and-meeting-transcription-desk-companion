import { AlarmClock, CalendarDays, Check, Cpu, Crosshair, Keyboard, Mic, Settings, Sun, Users } from "lucide-react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { api } from "../api/client";
import { useLive, usePip } from "../api/live";
import { cn } from "../lib/utils";
import { PipMark } from "./PipMark";
import { StatusPill } from "./StatusPill";
import { Button } from "./ui/button";

export const NAV = [
  { to: "/", label: "Today", icon: Sun },
  { to: "/calendar", label: "Calendar", icon: CalendarDays },
  { to: "/voice", label: "Brain Dump", icon: Mic },
  { to: "/focus", label: "Focus", icon: Crosshair },
  { to: "/meetings", label: "Meetings", icon: Users },
  { to: "/alarms", label: "Alarms", icon: AlarmClock },
  { to: "/device", label: "PIP device", icon: Cpu, pip: true },
  { to: "/settings", label: "Settings", icon: Settings },
];

/** The views in the sidebar: "PIP device" only once a board was connected to this app. */
export function navFor(pipKnown: boolean) {
  return NAV.filter((n) => pipKnown || !("pip" in n));
}

function AlarmBanner() {
  const { state, run } = useLive();
  const [now, setNow] = useState(() => Date.now());
  const r = state?.ringing;
  useEffect(() => {
    if (!r?.test) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [r?.test]);
  if (!r) return null;
  const left = r.test && r.expires_at_ms ? Math.max(0, Math.ceil((r.expires_at_ms - now) / 1000)) : null;
  return (
    <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent-line
      bg-accent-soft px-4 py-3">
      <p className="text-sm font-semibold text-accent-ink">
        {r.test ? "Test alarm" : "Alarm"} · {r.hhmm} — {r.title}
        {left !== null && <span className="ml-2 font-normal">(closes by itself in {left} s)</span>}</p>
      <div className="flex gap-2">
        {!r.test && <Button size="sm" onClick={() => run(() => api.ackAlarm(true))}>Snooze 5 min</Button>}
        <Button size="sm" variant="primary" onClick={() => run(() => api.ackAlarm(false))}>Dismiss</Button>
      </div>
    </div>
  );
}

function ErrorBanner() {
  const { state, run } = useLive();
  const e = state?.error;
  if (!e) return null;
  return (
    <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-danger-line
      bg-danger-soft px-4 py-3">
      <p className="text-sm"><span className="font-semibold text-danger">{e.title}.</span> {e.text}</p>
      <Button size="sm" variant="primary" onClick={() => run(() => api.dismissError())}>Dismiss</Button>
    </div>
  );
}

function AckBanner() {
  // "Alarm set: Wed 05:00" - shown for a few seconds after PIP schedules something
  const { state } = useLive();
  const a = state?.ack;
  const [hidden, setHidden] = useState<number | null>(null);
  useEffect(() => {
    if (!a) return;
    const t = window.setTimeout(() => setHidden(a.id), 8000);
    return () => window.clearTimeout(t);
  }, [a]);
  if (!a || hidden === a.id) return null;
  return (
    <div role="status" className="mb-4 flex items-center gap-2 rounded-2xl border border-ok-line bg-ok-soft px-4 py-3">
      <Check size={16} aria-hidden className="text-ok" />
      <p className="text-sm font-semibold text-ok">{a.text}</p>
    </div>
  );
}

function RecordingBanner() {
  // PIP is recording a meeting: show it everywhere, with the running time (from the meetings status)
  const { meetingEvt } = useLive();
  const [rec, setRec] = useState<{ id: string; recorded_s: number; at: number } | null>(null);
  const [s, setS] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = () => api.meetings().then((m) => {
      if (!alive) return;
      const r = m.status.recording[0];
      setRec(r ? { ...r, at: Date.now() } : null);
      if (r) setS(Math.floor(r.recorded_s));
    }).catch(() => undefined);
    void load();
    const t = window.setInterval(load, 15000);
    return () => { alive = false; window.clearInterval(t); };
  }, [meetingEvt.n]);
  useEffect(() => {
    if (!rec) return;
    const t = window.setInterval(() => setS(Math.floor(rec.recorded_s + (Date.now() - rec.at) / 1000)), 1000);
    return () => window.clearInterval(t);
  }, [rec]);
  if (!rec) return null;
  const hms = `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ""}${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  return (
    <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-danger-line
      bg-danger-soft px-4 py-3">
      <p className="flex items-center gap-2 text-sm font-semibold text-danger">
        <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-danger" aria-hidden />
        PIP is recording a meeting · <span className="tabular">{hms}</span>
        <span className="font-normal text-ink-2">— hold KEY on PIP to stop; the transcript appears in Meetings.</span></p>
      <NavLink to="/meetings" className="text-sm font-semibold underline">Open Meetings</NavLink>
    </div>
  );
}

function ConfirmBanner() {
  const { state, run } = useLive();
  const p = state?.pending_confirmation;
  if (!p) return null;
  return (
    <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line
      bg-surface px-4 py-3">
      <p className="text-sm"><span className="font-semibold">Confirm time:</span> {p.question}</p>
      <div className="flex gap-2">
        <Button size="sm" onClick={() => run(() => api.dismissConfirm())}>Not now — park it</Button>
        <Button size="sm" variant="primary" onClick={() => run(() => api.confirm())}>Confirm</Button>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { error } = useLive();
  const pip = usePip();
  const nav = navFor(pip.known);
  const [help, setHelp] = useState(false);
  return (
    <div className="flex min-h-full">
      <aside aria-label="Sidebar" className="sticky top-0 z-30 flex h-screen w-[68px] shrink-0 flex-col border-r border-line bg-paper-2
        px-2 py-3 lg:w-[188px] lg:px-3">
        <div className="mb-4 flex items-center gap-2.5 px-1.5">
          <PipMark size={30} />
          <div className="hidden leading-tight lg:block">
            <p className="text-lg font-bold tracking-[-0.02em]">PIP</p>
            <p className="text-[11px] text-muted">Plan · Focus · Achieve</p>
          </div>
        </div>
        <nav aria-label="Main" className="flex flex-col gap-1">
          {nav.map((n, i) => (
            <NavLink key={n.to} to={n.to} end={n.to === "/"} aria-keyshortcuts={String(i + 1)} title={`${n.label} (${i + 1})`}
              className={({ isActive }) => cn("flex items-center justify-center gap-2.5 rounded-xl px-2 py-2.5 text-sm font-semibold lg:justify-start lg:px-3",
                isActive ? "bg-ink text-paper" : "text-ink-2 hover:bg-paper-2")}>
              <n.icon size={18} aria-hidden /> <span className="hidden lg:inline">{n.label}</span>
            </NavLink>
          ))}
        </nav>
        {/* Link status right under the menu, as in the brand's Today design (BRAND.md §5) */}
        {pip.known && <div className="mt-4"><StatusPill /></div>}
        <div className="mt-2 flex-1" />
        <div className="space-y-2">
          <div className="relative">
            <button type="button" onClick={() => setHelp((h) => !h)} aria-expanded={help} title="Keyboard shortcuts"
              className="flex w-full items-center justify-center gap-2.5 rounded-xl px-2 py-2 text-sm text-muted hover:bg-paper-2 lg:justify-start lg:px-3">
              <Keyboard size={16} aria-hidden /> <span className="hidden lg:inline">Shortcuts</span></button>
            {help && <div role="dialog" aria-label="Keyboard shortcuts" className="absolute bottom-11 left-0 z-40 w-64 rounded-2xl border border-line bg-surface p-3 text-xs shadow-xl">
              <p><kbd>Space</kbd> start / pause the timer</p><p><kbd>N</kbd> brain dump · <kbd>S</kbd> split the step</p>
              <p><kbd>1</kbd>–<kbd>{nav.length}</kbd> switch views</p>
              <p className="mt-1 text-muted">In a meeting: <kbd>Space</kbd> play · <kbd>J</kbd>/<kbd>L</kbd> ±5 s · <kbd>/</kbd> search · <kbd>N</kbd> next match</p>
            </div>}
          </div>
        </div>
      </aside>
      <main className="mx-auto w-full min-w-0 max-w-[1440px] flex-1 px-4 py-5 sm:px-6">
        <AlarmBanner />
        <ErrorBanner />
        <AckBanner />
        <ConfirmBanner />
        <RecordingBanner />
        {error && <p role="alert" className="mb-4 rounded-xl border border-line bg-surface px-4 py-2 text-sm text-ink-2">
          {error}</p>}
        {children}
      </main>
    </div>
  );
}
