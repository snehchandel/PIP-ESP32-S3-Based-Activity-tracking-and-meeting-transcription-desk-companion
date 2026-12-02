import type { HTMLAttributes, InputHTMLAttributes, LabelHTMLAttributes, ReactNode, Ref, SelectHTMLAttributes,
  TextareaHTMLAttributes } from "react";
import { cn } from "../../lib/utils";

export function Card({ className, ...p }: HTMLAttributes<HTMLElement>) {
  return <section className={cn("rounded-[var(--radius-card)] bg-surface p-5 shadow-card",
    className)} {...p} />;
}

export function CardTitle({ children, aside, id }: { children: ReactNode; aside?: ReactNode; id?: string }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 id={id} className="text-base font-bold text-ink">{children}</h2>
      {aside}
    </div>
  );
}

type Tone = "neutral" | "accent" | "ok" | "ink";
const TONES: Record<Tone, string> = {
  neutral: "bg-paper-2 text-ink-2",
  accent: "bg-accent-soft text-accent-ink",
  ok: "bg-ok-soft text-ok",
  ink: "bg-ink text-paper",
};

/** Tags are flat fills with no border, so they never look like buttons (BRAND.md §2). */
export function Badge({ tone = "neutral", className, ...p }: HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold",
    TONES[tone], className)} {...p} />;
}

const field = "w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-muted " +
  "focus:border-accent focus:outline-none";

export function Input({ className, ...p }: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  return <input className={cn(field, "h-10", className)} {...p} />;
}

export function Textarea({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: Ref<HTMLTextAreaElement> }) {
  return <textarea className={cn(field, "min-h-24 resize-y leading-relaxed", className)} {...p} />;
}

export function Select({ className, ...p }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn(field, "h-10", className)} {...p} />;
}

export function Label({ className, ...p }: LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("mb-1 block text-[13px] font-semibold text-ink-2", className)} {...p} />;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-lg bg-paper-2 px-4 py-6 text-center text-sm text-muted">{children}</p>;
}

/* Kind marks (docs/BRAND.md §3): every item shows what it is with the same small mark everywhere, in the colour of
   its pastel card. */
export type Kind = "task" | "reminder" | "alarm" | "event" | "done" | "parked";
const KIND_DOT: Record<Kind, string> = {
  task: "rounded-[3px] bg-tint-task-sub",
  reminder: "rounded-full bg-tint-reminder-sub",
  alarm: "rounded-full border-2 border-tint-alarm-sub",
  event: "rounded-full bg-event",
  done: "rounded-full bg-ok",
  parked: "rounded-full border-[1.5px] border-muted",
};

export function KindDot({ kind, className }: { kind: Kind; className?: string }) {
  return <span aria-hidden className={cn("inline-block h-2.5 w-2.5 shrink-0", KIND_DOT[kind], className)} />;
}

/** The timer ring (BRAND.md §5): a 2 px track and a 4 px accent arc that empties as the step runs, the time left in
    the middle in mono tabular figures. */
export function Dial({ remainingMs, totalMs, running, label, size = 104, ariaLabel = "Time remaining", caption }: {
  remainingMs: number; totalMs: number; running: boolean; label: string; size?: number; ariaLabel?: string; caption?: string;
}) {
  const r = 44;
  const c = 2 * Math.PI * r;
  const left = totalMs > 0 ? Math.max(0, Math.min(1, remainingMs / totalMs)) : 0;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden>
        <circle cx="50" cy="50" r={r} fill="none" stroke="var(--color-line)" strokeWidth="2" />
        <circle cx="50" cy="50" r={r} fill="none" stroke={running ? "var(--color-accent)" : "var(--color-muted)"}
          strokeWidth="4" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - left)}
          className="transition-[stroke-dashoffset] duration-700" />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="tabular font-mono font-semibold leading-none tracking-tight"
          style={{ fontSize: size * 0.21 }} aria-label={ariaLabel}>{label}</span>
        <span className="meta mt-1 !text-[11px]">
          {caption ?? (running ? "left" : "paused")}</span>
      </div>
    </div>
  );
}

/** A task's steps as short bars: done = ok, current = accent, to come = line (BRAND.md §5). */
export function StepBars({ total, current }: { total: number; current: number }) {
  return (
    <div className="flex gap-1" role="img" aria-label={`Step ${current + 1} of ${total}`}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={cn("h-1.5 flex-1 rounded-full",
          i < current ? "bg-ok" : i === current ? "bg-accent" : "bg-line")} />
      ))}
    </div>
  );
}

/** Section heading with a count chip ("Today  3"): sentence case, no tracked-out capitals (BRAND.md §4). */
export function SectionTitle({ title, count, aside }: { title: string; count?: number; aside?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center gap-2">
      <h2 className="text-base font-bold text-ink">{title}</h2>
      {count !== undefined && <span className="tabular rounded-full bg-paper-2 px-2 py-px text-xs font-semibold text-muted">{count}</span>}
      {aside && <span className="ml-auto">{aside}</span>}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-[26px] font-extrabold leading-tight tracking-[-0.02em]">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}
