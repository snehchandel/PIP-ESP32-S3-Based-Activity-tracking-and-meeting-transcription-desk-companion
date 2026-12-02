import { Sparkles } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api/client";
import { useLive } from "../api/live";
import { Button } from "./ui/button";
import { Input } from "./ui/primitives";

/** Quick brain dump: plans + commits immediately unless a time needs confirming. Form text survives disconnects. */
export function BrainDumpBar() {
  const { run, health } = useLive();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const nav = useNavigate();
  const submit = async () => {
    if (!text.trim()) return;
    setBusy(true);
    const r = await run(() => api.plan(text.trim(), true));
    setBusy(false);
    if (r) {
      setNote(r.plan.summary || "Planned.");
      setText("");
    }
  };
  const hint = note ?? (health?.planner_mode === "KIMI" ? null : "AI not set up — add your Kimi key in Settings");
  // Quick capture stays slim (BRAND.md §6): one 44 px pill row, so it never competes with Now focusing.
  return (
    <form aria-label="Quick brain dump" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div className="flex h-11 items-center gap-1.5 rounded-full bg-surface pl-2 pr-1.5 shadow-card ring-1 ring-transparent
        focus-within:ring-accent">
        <label htmlFor="brain-dump-input" className="sr-only">Brain dump</label>
        <Input id="brain-dump-input" value={text} onChange={(e) => setText(e.target.value)} aria-keyshortcuts="N"
          className="h-9 border-0 bg-transparent focus:border-0 focus-visible:outline-none"
          placeholder="Dump it here… e.g. “Finish Q3 report, also call the dentist, alarm at 3pm”" />
        <Button type="button" size="sm" variant="ghost" className="h-8" onClick={() => nav("/voice", { state: { text } })}
          disabled={!text.trim()}>Review first</Button>
        <Button type="submit" size="sm" variant="primary" className="h-8" disabled={busy || !text.trim()}>
          <Sparkles size={15} aria-hidden /> {busy ? "Planning…" : "Plan it"}</Button>
      </div>
      <p className={hint ? "mt-1.5 px-1 text-xs text-muted" : "sr-only"} aria-live="polite">{hint}</p>
    </form>
  );
}
