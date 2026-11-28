import { Bluetooth, Laptop, Loader2, Mic, Pause, Play, Smartphone, Square, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "../api/client";
import { useLive } from "../api/live";
import type { MicLevel, RecordingSources } from "../api/types";
import { clock } from "../lib/meetingFormat";
import { cn } from "../lib/utils";
import { PairPhoneDialog } from "./PairPhone";
import { Button } from "./ui/button";
import { Badge, Card, CardTitle, Input, Label, Select } from "./ui/primitives";

/* "Record a meeting": pick where the sound comes from - this PC (any microphone Windows knows, plus the PC's own
   sound for calls), the PIP board, or a phone - and start. Whatever records it, the PC transcribes and summarises. */

type Where = "pc" | "pip" | "phone";

function Meter({ level, label }: { level: number; label: string }) {
  const pct = Math.min(100, Math.sqrt(Math.max(0, level)) * 260);
  return (
    <div className="flex items-center gap-2 text-xs text-muted">
      <span className="w-24 shrink-0">{label}</span>
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-paper-2" role="meter" aria-label={`${label} level`}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
        <div className={cn("h-full rounded-full transition-[width] duration-150", pct > 92 ? "bg-[#c0392b]" : "bg-sage")}
          style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function RecordPanel({ onOpen }: { onOpen: (id: string) => void }) {
  const { run, pcRec, streamsN } = useLive();
  const [where, setWhere] = useState<Where>("pc");
  const [src, setSrc] = useState<RecordingSources | null>(null);
  const [mic, setMic] = useState<string>("");
  const [pcSound, setPcSound] = useState(true);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [test, setTest] = useState<MicLevel | "busy" | null>(null);
  const [pair, setPair] = useState(false);
  const [open, setOpen] = useState(() => localStorage.getItem("pip.record.open") === "1");
  const expand = (o: boolean, w?: Where) => { setOpen(o); if (w) setWhere(w); localStorage.setItem("pip.record.open", o ? "1" : "0"); };

  const load = useCallback(() => {
    void api.recordingSources().then((s) => {
      setSrc(s);
      setMic((m) => m || s.microphones.find((x) => x.default)?.id || "");
    }).catch(() => undefined);
  }, []);
  useEffect(() => { load(); }, [load, streamsN]);

  const chosen = src?.microphones.find((m) => m.id === mic);
  const active = pcRec.active;
  const streams = src?.recording.streams ?? [];

  const start = async () => {
    setBusy(true);
    setTest(null);
    await run(() => api.startRecording(mic || null, pcSound, title.trim()));
    setBusy(false);
  };
  const stop = async () => {
    setBusy(true);
    const r = await run(() => api.stopRecording());
    setBusy(false);
    setTitle("");
    if (r) onOpen(r.meeting_id);
  };
  const testMic = async () => {
    setTest("busy");
    const r = await run(() => api.micLevel(mic || null));
    setTest(r ?? null);
  };

  return (
    <Card aria-label="Record a meeting" className={cn("mb-5", !active && !open && "p-3")}>
      {!active && !open ? (
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-2 text-[15px] font-bold tracking-tight">Record a meeting</h2>
          <Button variant="amber" disabled={busy || !src || src.microphones.length === 0} onClick={() => void start()}
            title={`Microphone: ${chosen?.name ?? "Windows default"}${pcSound ? " + this PC's sound" : ""}`}>
            {busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <span className="h-2.5 w-2.5 rounded-full bg-white" />} Start on this PC</Button>
          <Button onClick={() => expand(true, "pip")}><Mic size={14} aria-hidden /> On PIP</Button>
          <Button onClick={() => expand(true, "phone")}><Smartphone size={14} aria-hidden /> With a phone</Button>
          <Button variant="ghost" onClick={() => expand(true, "pc")}>Microphone & options</Button>
          {streams.length > 0 && <Badge tone="amber" className="ml-auto">{streams.length} phone/app recording</Badge>}
        </div>
      ) : (<>
      <CardTitle aside={active ? <Badge tone="amber"><span className="h-2 w-2 animate-pulse rounded-full bg-[#c0392b]" />
        {pcRec.paused ? "Paused" : "Recording on this PC"}</Badge> : <Button size="sm" variant="ghost" onClick={() => expand(false)}>Hide</Button>}>Record a meeting</CardTitle>

      {active ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-4">
            <p className="tabular text-4xl font-extrabold tracking-tight">{clock(pcRec.seconds ?? 0)}</p>
            <div className="min-w-56 flex-1 space-y-1.5">
              <Meter label="You (microphone)" level={pcRec.mic?.level ?? 0} />
              {pcRec.pc_sound?.on && <Meter label="The call (PC sound)" level={pcRec.pc_sound.level} />}
            </div>
            <div className="flex gap-2">
              <Button disabled={busy} onClick={() => void run(() => api.pauseRecording(!!pcRec.paused))}>
                {pcRec.paused ? <><Play size={14} aria-hidden /> Resume</> : <><Pause size={14} aria-hidden /> Pause</>}</Button>
              <Button variant="primary" disabled={busy} onClick={() => void stop()}>
                {busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Square size={14} aria-hidden />} Stop</Button>
            </div>
          </div>
          <p className="text-xs text-muted">Microphone: {pcRec.mic?.name || "…"}{pcRec.pc_sound?.on ? " · also recording what this PC plays" : ""}.
            {pcRec.paused ? " Nothing is recorded while paused." : " Stop when the meeting ends: PIP then transcribes it on this PC."}</p>
          {pcRec.warning && <p role="alert" className="flex items-start gap-2 rounded-xl bg-amber-soft px-3 py-2 text-sm text-amber-ink">
            <TriangleAlert size={16} className="mt-0.5 shrink-0" aria-hidden /> {pcRec.warning}</p>}
          {pcRec.mic?.bluetooth && <p className="flex items-start gap-2 text-xs text-muted"><Bluetooth size={14} aria-hidden />
            A Bluetooth headset's microphone switches it to phone-call quality. Use the PC's microphone if the sound gets worse.</p>}
        </div>
      ) : (
        <>
          <div role="radiogroup" aria-label="Record with" className="mb-4 grid gap-2 sm:grid-cols-3">
            {([["pc", "This PC", Laptop, "Its microphone, a headset or a USB mic"],
              ["pip", "PIP", Mic, src?.pip.connected ? "Connected" : "Not connected"],
              ["phone", "A phone", Smartphone, "iPhone or Android, no app needed"]] as const).map(([k, name, Icon, hint]) => (
              <button key={k} type="button" role="radio" aria-checked={where === k} onClick={() => setWhere(k)}
                className={cn("flex items-start gap-3 rounded-2xl border px-3 py-2.5 text-left",
                  where === k ? "border-ink bg-white" : "border-line bg-white/50 hover:bg-white")}>
                <Icon size={18} className="mt-0.5 shrink-0" aria-hidden />
                <span><span className="block text-sm font-semibold">{name}</span><span className="text-xs text-muted">{hint}</span></span>
              </button>))}
          </div>

          {where === "pc" && (
            <div className="space-y-3">
              {src && src.microphones.length === 0 ? (
                <p className="text-sm text-[#8a3b2e]">Windows doesn't list any microphone. Plug one in (or turn it on in
                  Windows Settings › Sound), then <button className="underline" onClick={load}>look again</button>.</p>
              ) : (
                <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                  <div>
                    <Label htmlFor="rec-mic">Microphone</Label>
                    <div className="flex gap-2">
                      <Select id="rec-mic" value={mic} onChange={(e) => { setMic(e.target.value); setTest(null); }}>
                        {(src?.microphones ?? []).map((m) => (
                          <option key={m.id} value={m.id}>{m.name}{m.default ? " (Windows default)" : ""}</option>))}
                      </Select>
                      <Button onClick={() => void testMic()} disabled={test === "busy"} title="Listen for a moment">
                        {test === "busy" ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Mic size={14} aria-hidden />} Test</Button>
                    </div>
                    {test && test !== "busy" && (
                      <div className="mt-2 space-y-1">
                        <Meter label="Sound level" level={test.rms} />
                        <p className={cn("text-xs", test.verdict === "good" ? "text-sage" : "text-[#8a3b2e]")} role="status">
                          {test.verdict === "good" ? "Sounds good." : test.verdict === "quiet"
                            ? "Quiet - move closer or turn the microphone up in Windows."
                            : "Nothing heard. Is it muted? Try another microphone."}</p>
                      </div>)}
                    {chosen?.bluetooth && <p className="mt-1.5 flex items-start gap-1.5 text-xs text-muted"><Bluetooth size={13} className="mt-0.5" aria-hidden />
                      A Bluetooth headset's microphone records at phone-call quality. The PC's own microphone usually sounds better.</p>}
                  </div>
                  <div>
                    <Label htmlFor="rec-title">What is it? <span className="normal-case text-muted">(optional)</span></Label>
                    <Input id="rec-title" value={title} placeholder="Named after your calendar if you leave it empty"
                      onChange={(e) => setTitle(e.target.value)} />
                  </div>
                </div>
              )}
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" aria-label="Also record what this PC plays" checked={pcSound} disabled={!src?.pc_sound.available}
                  onChange={(e) => setPcSound(e.target.checked)} />
                <span><b>Also record what this PC plays</b> - the other people on a Teams, Zoom or Meet call.
                  <span className="block text-xs text-muted">Kept on its own track, so PIP can tell the people in the room from the people on the call.
                    Headphones give the cleanest result.</span></span>
              </label>
              <Button variant="amber" size="lg" disabled={busy || !src || src.microphones.length === 0} onClick={() => void start()}>
                {busy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <span className="h-3 w-3 rounded-full bg-white" />} Start recording</Button>
            </div>
          )}

          {where === "pip" && (
            <div className="space-y-2 text-sm">
              <p>On PIP: <b>hold KEY</b>, choose <b>Meeting</b>, then <b>hold KEY again</b> to start. Hold KEY once more to stop.</p>
              <p className="text-muted">{src?.pip.connected ? "PIP is connected - the recording appears in the list below." :
                "PIP isn't connected right now. Plug it in with the USB cable, or check Device › Wi-Fi."}</p>
            </div>
          )}

          {where === "phone" && (
            <div className="space-y-2 text-sm">
              <p>Your phone records, and this PC transcribes and summarises - nothing goes to the cloud. Connect it once:</p>
              <ol className="list-decimal space-y-1 pl-5 text-muted">
                <li>Phone and PC on the same Wi-Fi.</li>
                <li>Scan the QR code with the phone's camera. A PIP page opens - no app to install.</li>
                <li>Tap <b>Start recording</b> on the phone. Or send a file from Voice Memos / Recorder.</li>
              </ol>
              <Button variant="primary" onClick={() => setPair(true)}><Smartphone size={14} aria-hidden /> Connect a phone</Button>
            </div>
          )}
        </>
      )}

      {streams.length > 0 && (
        <ul className="mt-4 space-y-1 border-t border-line pt-3 text-sm">
          {streams.map((s) => (
            <li key={s.meeting_id} className="flex items-center gap-2">
              <Smartphone size={14} aria-hidden /> <b>{s.name}</b> is recording · <span className="tabular">{clock(s.seconds)}</span>
              {s.paused && <Badge>paused</Badge>}{!s.connected && <Badge tone="amber">reconnecting</Badge>}
              <Button size="sm" variant="ghost" className="ml-auto" onClick={() => onOpen(s.meeting_id)}>Open</Button>
            </li>))}
        </ul>
      )}
      </>)}
      <PairPhoneDialog open={pair} onOpenChange={setPair} />
    </Card>
  );
}
