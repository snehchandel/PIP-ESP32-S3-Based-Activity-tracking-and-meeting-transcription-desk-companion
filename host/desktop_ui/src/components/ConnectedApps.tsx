import { Bot, Copy, KeyRound, Link2, Loader2, Plus, Smartphone, Trash2, Webhook as WebhookIcon, Wifi } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "../api/client";
import { useLive } from "../api/live";
import type { AppsInfo, McpConfig } from "../api/types";
import { copyText } from "../lib/copy";
import { PairPhoneDialog } from "./PairPhone";
import { Button } from "./ui/button";
import { Dialog } from "./ui/dialog";
import { Badge, Card, CardTitle, Input, Label } from "./ui/primitives";

/* Connected apps (ADR-042): phones and other people's apps with their own key and permissions, the home-network
   switch, setup for AI assistants (MCP), and webhooks. Builders: docs/API.md. */

function ago(iso: string | null): string {
  if (!iso) return "never used";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  return s < 90 ? "used just now" : s < 5400 ? `used ${Math.round(s / 60)} min ago` : s < 129600 ? `used ${Math.round(s / 3600)} h ago`
    : `used ${new Date(iso).toLocaleDateString()}`;
}

function CopyRow({ label, value }: { label: string; value: string }) {
  const [ok, setOk] = useState(false);
  return (
    <div>
      <Label>{label}</Label>
      <div className="flex gap-2">
        <Input readOnly value={value} className="font-mono text-xs" aria-label={label} onFocus={(e) => e.target.select()} />
        <Button onClick={async () => { if (await copyText(value)) { setOk(true); window.setTimeout(() => setOk(false), 1500); } }}
          title="Copy"><Copy size={14} aria-hidden />{ok ? " Copied" : ""}</Button>
      </div>
    </div>
  );
}

function AddAppDialog({ info, open, onOpenChange, onDone }: { info: AppsInfo; open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const { run } = useLive();
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<string[]>(["meetings:read"]);
  const [key, setKey] = useState("");
  const close = () => { onOpenChange(false); onDone(); setName(""); setScopes(["meetings:read"]); setKey(""); };
  const toggle = (s: string) => setScopes((x) => (x.includes(s) ? x.filter((y) => y !== s) : [...x, s]));
  return (
    <Dialog open={open} onOpenChange={(o) => { if (o) onOpenChange(true); else close(); }} title="Add an app"
      description="A key for your own app, script or AI assistant. It can only do what you tick here, and you can remove it any time.">
      {key ? (
        <div className="space-y-3">
          <p className="text-sm"><b>Copy the key now</b> - PIP doesn't show it again (it only keeps a fingerprint).</p>
          <CopyRow label="Access key" value={key} />
          <p className="text-xs text-muted">Send it as <code>Authorization: Bearer {key.slice(0, 8)}…</code>. Guide with examples: docs/API.md, or this PC's <a className="underline" href="/api/docs" target="_blank" rel="noreferrer">API reference</a>.</p>
          <div className="flex justify-end"><Button variant="primary" onClick={close}>Done</Button></div>
        </div>
      ) : (
        <div className="space-y-3">
          <div><Label htmlFor="app-name">Name</Label><Input id="app-name" value={name} placeholder="e.g. My meeting app" onChange={(e) => setName(e.target.value)} /></div>
          <fieldset><legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">It may</legend>
            <div className="space-y-1.5">{Object.entries(info.scopes).map(([s, what]) => (
              <label key={s} className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" aria-label={s} checked={scopes.includes(s)} onChange={() => toggle(s)} />
                <span><code className="text-xs">{s}</code> - {what}</span></label>))}</div></fieldset>
          <div className="flex justify-end gap-2">
            <Button onClick={close}>Cancel</Button>
            <Button variant="primary" disabled={!name.trim() || scopes.length === 0} onClick={async () => {
              const r = await run(() => api.addApp(name.trim(), scopes));
              if (r) setKey(r.key);
            }}><KeyRound size={14} aria-hidden /> Make the key</Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

export function ConnectedAppsCard() {
  const { run } = useLive();
  const [info, setInfo] = useState<AppsInfo | null>(null);
  const [mcp, setMcp] = useState<McpConfig | null>(null);
  const [phone, setPhone] = useState(false);
  const [pairApp, setPairApp] = useState(false);
  const [add, setAdd] = useState(false);
  const [hookUrl, setHookUrl] = useState("");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    void api.apps().then(setInfo).catch(() => undefined);
    void api.mcpConfig().then(setMcp).catch(() => undefined);
  }, []);
  useEffect(() => { load(); }, [load]);
  if (!info) return null;
  const lan = info.lan;
  return (
    <Card aria-label="Connected apps" className="lg:col-span-2">
      <CardTitle aside={<a className="text-xs text-muted underline" href="/api/docs" target="_blank" rel="noreferrer">API reference</a>}>
        <span className="inline-flex items-center gap-2"><Link2 size={16} aria-hidden /> Connected apps &amp; phones</span></CardTitle>
      <p className="mb-3 text-sm text-muted">Phones, your own apps and AI assistants can use PIP on this PC - each with its own key, only for what you allow.
        Nothing goes through the internet unless you set up a tunnel yourself.</p>

      <div className="mb-4 flex flex-wrap gap-2">
        <Button variant="primary" onClick={() => setPhone(true)}><Smartphone size={14} aria-hidden /> Connect a phone</Button>
        <Button onClick={() => setPairApp(true)}><Link2 size={14} aria-hidden /> Pair an app with a code</Button>
        <Button onClick={() => setAdd(true)}><Plus size={14} aria-hidden /> Add an app with a key</Button>
      </div>

      {info.apps.length === 0 ? <p className="mb-4 text-sm text-muted">Nothing connected yet.</p> : (
        <ul className="mb-4 space-y-2">{info.apps.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white/60 px-3 py-2">
            {a.kind === "phone" ? <Smartphone size={15} aria-hidden /> : <Bot size={15} aria-hidden />}
            <span className="font-semibold">{a.name}</span>
            <span className="text-xs text-muted">{a.prefix}… · {ago(a.last_used_at)}</span>
            <span className="flex flex-wrap gap-1">{a.scopes.map((s) => <Badge key={s}>{s}</Badge>)}</span>
            <Button size="sm" variant="danger" className="ml-auto" onClick={async () => { await run(() => api.removeApp(a.id)); load(); }}>
              <Trash2 size={13} aria-hidden /> Remove</Button>
          </li>))}</ul>)}

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-2">
          <h3 className="flex items-center gap-1.5 text-sm font-bold"><Wifi size={14} aria-hidden /> Home network</h3>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={lan.enabled} disabled={busy} aria-label="Reachable on my home network"
              onChange={async (e) => { setBusy(true); await run(() => api.setLan(e.target.checked)); setBusy(false); load(); }} />
            <span>Reachable on my home network <span className="block text-xs text-muted">HTTPS on port {lan.port}. Every call needs a key; this PC's own app stays private.</span></span>
          </label>
          {lan.enabled && lan.urls.map((u) => <p key={u} className="font-mono text-xs">{u}</p>)}
          {lan.error && <p className="text-xs text-[#8a3b2e]">{lan.error}</p>}
          <p className="text-xs text-muted">Away from home: put PIP behind Tailscale (<code>tailscale serve</code>) - keys work the same.</p>
        </div>
        <div className="space-y-2">
          <h3 className="flex items-center gap-1.5 text-sm font-bold"><Bot size={14} aria-hidden /> AI assistants (MCP)</h3>
          <p className="text-xs text-muted">Let Claude or another assistant read your meetings, search and ask them, and start recordings.</p>
          {mcp && <>
            <CopyRow label="Claude Code" value={mcp.claude_code} />
            <CopyRow label="Claude Desktop (claude_desktop_config.json)" value={JSON.stringify(mcp.claude_desktop)} />
            <CopyRow label="Other clients (HTTP)" value={mcp.url} />
          </>}
          <p className="text-xs text-muted">To limit an assistant, add an app with a key and set <code>PIP_MCP_KEY</code> (stdio) or send the key as a Bearer header.</p>
        </div>
        <div className="space-y-2">
          <h3 className="flex items-center gap-1.5 text-sm font-bold"><WebhookIcon size={14} aria-hidden /> Webhooks</h3>
          <p className="text-xs text-muted">Tell your own server when a meeting is recorded, transcribed or summarised (signed, no meeting content).</p>
          {info.webhooks.map((w) => (
            <div key={w.id} className="flex items-center gap-2 text-xs">
              <span className="min-w-0 flex-1 truncate font-mono" title={w.url}>{w.url}</span>
              <span className="text-muted">{w.last_status ? `last ${w.last_status}` : w.last_error ?? "not sent yet"}</span>
              <button aria-label="Remove webhook" className="rounded p-1 text-muted hover:text-ink" onClick={async () => { await run(() => api.removeWebhook(w.id)); load(); }}>
                <Trash2 size={12} /></button>
            </div>))}
          <div className="flex gap-2">
            <Input value={hookUrl} onChange={(e) => setHookUrl(e.target.value)} placeholder="https://…" className="h-8 text-xs" aria-label="Webhook URL" />
            <Button size="sm" disabled={!/^https?:\/\/./.test(hookUrl)} onClick={async () => {
              const r = await run(() => api.addWebhook(hookUrl.trim(), [], null));
              if (r?.secret) { setSecret(r.secret); setHookUrl(""); load(); }
            }}>Add</Button>
          </div>
          {secret && <CopyRow label="Signing secret (shown once)" value={secret} />}
        </div>
      </div>
      <PairPhoneDialog open={phone} onOpenChange={setPhone} onDone={load} />
      <PairPhoneDialog open={pairApp} onOpenChange={setPairApp} kind="app" scopes={["meetings:read", "meetings:write", "record"]} onDone={load} />
      <AddAppDialog info={info} open={add} onOpenChange={setAdd} onDone={load} />
      {busy && <Loader2 size={14} className="animate-spin" aria-hidden />}
    </Card>
  );
}
