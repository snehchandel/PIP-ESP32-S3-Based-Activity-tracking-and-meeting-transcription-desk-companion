import { Copy, Loader2, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import { useLive } from "../api/live";
import type { PairCode } from "../api/types";
import { copyText } from "../lib/copy";
import { Button } from "./ui/button";
import { Dialog } from "./ui/dialog";
import { Input, Label } from "./ui/primitives";

/* Connect a phone (or another device's app) with a one-time code. Phones scan the QR code: it opens PIP's phone
   page on this PC over the home network, which swaps the code for the phone's own key. Apps type the code. */

export function PairPhoneDialog({ open, onOpenChange, kind = "phone", scopes, onDone }: {
  open: boolean; onOpenChange: (o: boolean) => void; kind?: "phone" | "app"; scopes?: string[]; onDone?: () => void;
}) {
  const { run } = useLive();
  const [name, setName] = useState(kind === "phone" ? "My phone" : "My app");
  const [code, setCode] = useState<PairCode | null>(null);
  const [left, setLeft] = useState(0);
  const [busy, setBusy] = useState(false);

  const make = useCallback(async () => {
    setBusy(true);
    const r = await run(() => api.pairCode(name.trim() || "Phone", kind, scopes));
    setBusy(false);
    if (r) { setCode(r); setLeft(r.expires_in); }
  }, [run, name, kind, scopes]);

  const done = useRef(onDone);
  const wasOpen = useRef(open);
  useEffect(() => { done.current = onDone; });
  useEffect(() => { // closed after being open: forget the code, let the caller reload (the phone may have paired)
    if (wasOpen.current && !open) { setCode(null); done.current?.(); }
    wasOpen.current = open;
  }, [open]);
  useEffect(() => {
    if (!code) return;
    const t = window.setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(t);
  }, [code]);

  const link = code?.links[0];
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={kind === "phone" ? "Connect a phone" : "Pair an app"}
      description={kind === "phone" ? "The phone records meetings and sends files; this PC transcribes and summarises them."
        : "Your app sends this code to POST /api/v1/pair and gets its own key (docs/API.md)."}>
      {!code ? (
        <div className="space-y-3">
          <div><Label htmlFor="pair-name">Name</Label>
            <Input id="pair-name" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <p className="text-xs text-muted">This also lets devices on your home network reach PIP (HTTPS, port 18424) - each one only with its own key.</p>
          <Button variant="primary" disabled={busy} onClick={() => void make()}>
            {busy && <Loader2 size={14} className="animate-spin" aria-hidden />} Make a code</Button>
        </div>
      ) : (
        <div className="space-y-3">
          {left === 0 ? (
            <p className="text-sm">That code has expired. <Button size="sm" onClick={() => void make()}><RefreshCw size={13} aria-hidden /> New code</Button></p>
          ) : (
            <>
              {kind === "phone" && link && (
                <div className="flex justify-center"><img src={api.qrUrl(link)} alt="QR code to connect a phone"
                  className="h-56 w-56 rounded-xl border border-line bg-white p-2" /></div>)}
              <p className="text-center"><span className="tabular rounded-lg bg-paper-2 px-3 py-1 text-2xl font-extrabold tracking-[0.2em]">{code.code}</span></p>
              <p className="text-center text-xs text-muted">Works once, for {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")} more.</p>
              {kind === "phone" ? (
                <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
                  <li>Phone on the same Wi-Fi as this PC. Point its camera at the code and open the link.</li>
                  <li>The browser warns that the connection isn't trusted the first time: the page has a button to install
                    PIP's certificate once (it only works for your own network).</li>
                  <li>The phone connects by itself. Then tap <b>Start recording</b>.</li>
                </ol>
              ) : (
                <p className="text-sm text-muted">PIP's address for your app: {code.lan.urls.length ? code.lan.urls.join(" or ") : "this PC is not on a network"}.</p>
              )}
              {link && <div className="flex gap-2"><Input readOnly value={link} aria-label="Link" className="text-xs" />
                <Button onClick={() => void copyText(link)} title="Copy the link"><Copy size={14} aria-hidden /></Button></div>}
              {code.lan.error && <p className="text-sm text-[#8a3b2e]">Home network: {code.lan.error}</p>}
            </>
          )}
        </div>
      )}
    </Dialog>
  );
}
