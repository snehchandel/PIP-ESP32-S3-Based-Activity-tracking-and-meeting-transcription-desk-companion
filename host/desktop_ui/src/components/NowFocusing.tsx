import { ArrowRight, Coffee, Pause, Play, SkipForward } from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { fmtMs, useLive, usePip } from "../api/live";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";
import { Card, Dial, StepBars } from "./ui/primitives";

/* Today's hero (docs/BRAND.md §1: one thing at a time): the step in focus, its dial and the one button you need
   right now (start/pause, next step, back from a break). The Focus page owns the step list and the step tools. */
export function NowFocusing() {
  const { state, run } = useLive();
  const pip = usePip();
  const task = state?.active_task;
  const openFocus = (
    <Button asChild size="sm" variant="ghost">
      <Link to="/focus">Open Focus <ArrowRight size={15} aria-hidden /></Link>
    </Button>
  );

  if (!state || !task) {
    return (
      <Card aria-label="Now focusing" className="flex flex-wrap items-center gap-5 px-6 py-5">
        <Dial remainingMs={0} totalMs={1} running={false} label="--:--" size={92} ariaLabel="No timer running" />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">Nothing in focus</p>
          <p className="mt-1 text-lg font-semibold">Pick one thing.</p>
          <p className="mt-0.5 text-sm text-muted">Dump a thought above{pip.known ? " or hold KEY on PIP" : ""}, then start it
            from Today or a parked tangent.</p>
        </div>
        {openFocus}
      </Card>
    );
  }

  const t = state.timer;
  const step = task.steps.find((s) => s.id === state.active_step_id);
  const idx = task.steps.findIndex((s) => s.id === step?.id);
  const running = t.state === "RUNNING";
  const done = state.ui_state === "STEP_DONE";
  const onBreak = state.ui_state === "BREAK";
  const label = onBreak ? "On a break" : done ? "Step done" : running ? "Now focusing" : t.started ? "Paused" : "Up now";
  const line = done ? (step ? `Up next: ${step.title}` : `Done: ${state.done_title}`)
    : onBreak ? "Stretch or grab some water." : step?.title ?? "All steps complete.";
  const time = onBreak ? state.break_remaining_ms : t.remaining_ms;
  const showDial = (step || onBreak) && !done;
  const doneCount = task.steps.filter((s) => s.status === "COMPLETED").length;

  return (
    <Card aria-label="Now focusing" className="px-6 py-5">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
        {showDial ? (
          <Dial remainingMs={time} totalMs={onBreak ? Math.max(time, 5 * 60_000) : t.total_ms}
            running={running || onBreak} label={fmtMs(time)} />
        ) : (
          <div className="flex h-[132px] w-[132px] shrink-0 flex-col items-center justify-center rounded-full bg-ok-soft text-ok">
            <span className="tabular text-3xl font-bold">{doneCount}/{task.steps.length}</span>
            <span className="mt-1 text-[10px] font-semibold uppercase tracking-[0.14em]">steps done</span>
          </div>
        )}
        <div className="min-w-0 flex-1 basis-72">
          <p className="truncate text-xs font-semibold uppercase tracking-[0.12em] text-muted">
            <span className={cn(running && "text-accent-ink", done && "text-ok")}>{label}</span>
            {" · "}{task.title}</p>
          <p className="mt-1 text-xl font-bold leading-snug tracking-tight [overflow-wrap:anywhere]">{line}</p>
          {step && task.steps.length > 1 && (
            <div className="mt-3 max-w-md">
              <StepBars total={task.steps.length} current={idx} />
              <p className="mt-1.5 text-xs text-muted">Step {Math.min(idx + 1, task.steps.length)} of {task.steps.length}
                {step.duration_min ? ` · ${step.duration_min} min` : ""}</p>
            </div>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {done ? (
              <>
                {step && <Button size="sm" variant="accent" onClick={() => run(() => api.timer("next"))}>
                  <SkipForward size={15} aria-hidden /> Start next step</Button>}
                <Button size="sm" onClick={() => run(() => api.timer("break"))}><Coffee size={15} aria-hidden /> Break</Button>
              </>
            ) : onBreak ? (
              <Button size="sm" variant="accent" onClick={() => run(() => api.timer("end-break"))}>I'm back</Button>
            ) : step ? (
              <Button size="sm" variant={running ? "outline" : "accent"} aria-keyshortcuts="Space"
                onClick={() => run(() => api.timer(running ? "pause" : "start"))}>
                {running ? <><Pause size={15} aria-hidden /> Pause</> : <><Play size={15} aria-hidden /> {t.started ? "Resume" : "Start"}</>}
              </Button>
            ) : null}
            {openFocus}
          </div>
        </div>
      </div>
    </Card>
  );
}
