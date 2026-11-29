/* PIP's phone page (ADR-043): pair with a one-time code, record a meeting (Web Audio -> PCM16 16 kHz over the
   /ws/record WebSocket), send a recorded file, see recent meetings. The key lives in this browser only. */
"use strict";

const $ = (id) => document.getElementById(id);
const KEY = "pip_key", APPNAME = "pip_app", BASES = "pip_bases", BASE = "pip_base";
let key = localStorage.getItem(KEY) || "";
/* Where the PC answers. Home routers can hand the PC a new IP after a restart; the page then reaches it by its .local
   name (or another address it had), saved when this phone paired. "" = the address this page was opened from. */
let base = localStorage.getItem(BASE) || "";
function bases() {
  try { return JSON.parse(localStorage.getItem(BASES) || "[]"); } catch { return []; }
}
async function findPc() {
  for (const b of ["", ...bases()]) {
    if (b === base) continue;
    try {
      const r = await fetch(b + "/api/v1/health", { cache: "no-store", signal: AbortSignal.timeout(2500) });
      if (r.ok) { base = b; localStorage.setItem(BASE, b); return true; }
    } catch { /* not there */ }
  }
  return false;
}
async function call(path, opts) {
  try {
    return await fetch(base + path, opts);
  } catch (e) {  // the PC moved: look for it under its other addresses, then try once more
    if (await findPc()) return fetch(base + path, opts);
    throw new Error("Can't reach your PC. Is it on, with PIP running, on the same Wi-Fi?");
  }
}

function show(id, on) { $(id).classList.toggle("hidden", !on); }
function say(id, text, cls) { const el = $(id); el.textContent = text; el.className = "status" + (cls ? " " + cls : ""); }
function deviceName() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  const m = ua.match(/Android [\d.]+; ([^;)]+)/);
  return m ? m[1].trim().slice(0, 40) : "Phone";
}
async function api(path, opts = {}) {
  const r = await call("/api/v1" + path, { ...opts, headers: { ...(opts.headers || {}), Authorization: "Bearer " + key } });
  if (r.status === 401) { forget(); throw new Error("This phone was disconnected in PIP. Connect it again."); }
  const body = r.headers.get("content-type")?.includes("json") ? await r.json() : await r.text();
  if (!r.ok) throw new Error(body?.detail || "PIP said " + r.status);
  return body;
}
function forget() { [KEY, APPNAME, BASES, BASE].forEach((k) => localStorage.removeItem(k)); key = ""; base = ""; render(); }

// ---- pairing ------------------------------------------------------------------------------------------------
async function pair(code) {
  say("pairStatus", "Connecting…");
  try {
    const r = await fetch("/api/v1/pair", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, name: deviceName() }) });
    const body = await r.json();
    if (!r.ok) throw new Error(body.detail || "That didn't work");
    key = body.key;
    localStorage.setItem(KEY, key);
    localStorage.setItem(BASES, JSON.stringify(body.addresses?.urls ?? []));
    localStorage.setItem(APPNAME, body.app.name);
    history.replaceState(null, "", location.pathname);
    render();
  } catch (e) { say("pairStatus", e.message, "err"); }
}
$("pairBtn").onclick = () => pair($("code").value.trim());
$("forget").onclick = forget;

async function findPcIfNeeded() {
  try {
    const r = await fetch(base + "/api/v1/health", { cache: "no-store", signal: AbortSignal.timeout(2500) });
    if (r.ok) return true;
  } catch { /* moved */ }
  return findPc();
}

// ---- recording ----------------------------------------------------------------------------------------------
const WORKLET = `class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.buf = []; this.n = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) { this.buf.push(new Float32Array(ch)); this.n += ch.length; }
    if (this.n >= sampleRate / 10) {           // every ~100 ms
      const out = new Int16Array(this.n); let o = 0, sq = 0;
      for (const b of this.buf) for (let i = 0; i < b.length; i++) { const v = Math.max(-1, Math.min(1, b[i])); sq += v * v; out[o++] = v * 32767; }
      this.port.postMessage({ pcm: out.buffer, rms: Math.sqrt(sq / this.n) }, [out.buffer]);
      this.buf = []; this.n = 0;
    }
    return true;
  }
}
registerProcessor("pip-tap", Tap);`;

const rec = { ctx: null, stream: null, ws: null, mid: null, rate: 16000, paused: false, seconds: 0, queue: [],
              timer: null, wake: null, stopping: false };

function fmt(s) { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
  return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(x).padStart(2, "0"); }

function connect(resume) {
  return new Promise((resolve, reject) => {
    const host = base ? new URL(base).host : location.host;
    const ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + host + "/ws/record?key=" + encodeURIComponent(key));
    ws.binaryType = "arraybuffer";
    ws.onopen = () => ws.send(JSON.stringify(resume
      ? { type: "resume_meeting", meeting_id: rec.mid }
      : { type: "start", title: $("title").value.trim(), format: "pcm16", rate: rec.rate }));
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.type === "started" || m.type === "resumed") { rec.mid = m.meeting_id; rec.ws = ws; flush(); resolve(); }
      else if (m.type === "stopped") { finished(); }
      else if (m.type === "error") { say("recStatus", m.detail, "err"); if (!rec.ws) reject(new Error(m.detail)); }
    };
    ws.onclose = (ev) => {
      if (rec.ws === ws) rec.ws = null;
      if (ev.code === 4401) { forget(); return; }
      if (rec.ctx && !rec.stopping) { say("recStatus", "Connection lost — still recording, reconnecting…", "err"); setTimeout(retry, 2000); }
      reject(new Error("couldn't reach PIP"));
    };
  });
}
async function retry() {
  if (!rec.ctx || rec.ws || rec.stopping) return;
  try { await connect(true); say("recStatus", "Back online — recording.", "ok"); } catch { setTimeout(retry, 3000); }
}
function flush() {
  while (rec.ws && rec.ws.readyState === 1 && rec.queue.length) rec.ws.send(rec.queue.shift());
}

async function start() {
  if (!(await findPcIfNeeded())) { say("recStatus", "Can't reach your PC. Is it on, with PIP running, on the same Wi-Fi?", "err"); return; }
  if (!window.isSecureContext || !navigator.mediaDevices) { show("tls", true); return; }
  $("recBtn").disabled = true;
  try {
    rec.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  } catch (e) {
    $("recBtn").disabled = false;
    say("recStatus", "No microphone: " + (e.name === "NotAllowedError" ? "allow it for this page in your browser settings." : e.message), "err");
    if (e.name === "NotAllowedError" || e.name === "SecurityError") show("tls", !window.isSecureContext);
    return;
  }
  try { rec.ctx = new AudioContext({ sampleRate: 16000 }); } catch { rec.ctx = new AudioContext(); }
  rec.rate = rec.ctx.sampleRate;
  await rec.ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" })));
  const node = new AudioWorkletNode(rec.ctx, "pip-tap");
  rec.ctx.createMediaStreamSource(rec.stream).connect(node);
  node.port.onmessage = (ev) => {
    $("level").style.width = Math.min(100, ev.data.rms * 400) + "%";
    if (rec.paused) return;
    rec.seconds += ev.data.pcm.byteLength / 2 / rec.rate;
    rec.queue.push(ev.data.pcm);
    if (rec.queue.length > 6000) rec.queue.shift();  // offline > 10 min: keep the newest audio
    flush();
  };
  rec.paused = false; rec.seconds = 0; rec.queue = []; rec.stopping = false;
  try { await connect(false); } catch (e) { cleanup(); say("recStatus", "Couldn't reach PIP: " + e.message, "err"); $("recBtn").disabled = false; return; }
  try { rec.wake = await navigator.wakeLock?.request("screen"); } catch { /* not offered: the user keeps the screen on */ }
  rec.timer = setInterval(() => { $("timer").textContent = fmt(rec.seconds); }, 250);
  show("recBtn", false); show("recCtl", true);
  say("recStatus", "Recording. Keep this page open with the screen on.", "ok");
}
function togglePause() {
  rec.paused = !rec.paused;
  rec.ws?.send(JSON.stringify({ type: rec.paused ? "pause" : "resume" }));
  $("pauseBtn").textContent = rec.paused ? "Resume" : "Pause";
  say("recStatus", rec.paused ? "Paused — nothing is recorded." : "Recording.", rec.paused ? "" : "ok");
}
function cleanup() {
  clearInterval(rec.timer);
  rec.stream?.getTracks().forEach((t) => t.stop());
  rec.ctx?.close();
  rec.wake?.release?.();
  rec.ctx = rec.stream = rec.wake = null;
  $("level").style.width = "0";
}
async function stop() {
  rec.stopping = true;
  $("stopBtn").disabled = true;
  say("recStatus", "Sending the last seconds…");
  const t0 = Date.now();
  while (rec.queue.length && Date.now() - t0 < 15000) { if (!rec.ws) await retry(); flush(); await new Promise((r) => setTimeout(r, 200)); }
  cleanup();
  if (rec.ws) rec.ws.send(JSON.stringify({ type: "stop" }));
  else finished();
}
function finished() {
  rec.ws?.close(); rec.ws = null;
  show("recBtn", true); show("recCtl", false);
  $("recBtn").disabled = false; $("stopBtn").disabled = false; $("pauseBtn").textContent = "Pause";
  say("recStatus", "Sent ✓ PIP is transcribing it on your PC.", "ok");
  loadRecent();
}
$("recBtn").onclick = start;
$("pauseBtn").onclick = togglePause;
$("stopBtn").onclick = stop;
window.addEventListener("beforeunload", (e) => { if (rec.ctx) { e.preventDefault(); e.returnValue = ""; } });

// ---- sending a file -----------------------------------------------------------------------------------------
function upload(file) {
  show("upProg", true); say("upStatus", "Sending " + file.name + "…");
  const title = file.name.replace(/\.[^.]+$/, "");
  const x = new XMLHttpRequest();
  x.open("POST", base + "/api/v1/meetings/import?filename=" + encodeURIComponent(file.name) + "&title=" + encodeURIComponent(title));
  x.setRequestHeader("Authorization", "Bearer " + key);
  x.upload.onprogress = (e) => { if (e.lengthComputable) $("upProg").value = e.loaded / e.total; };
  x.onload = () => {
    show("upProg", false);
    if (x.status < 300) { say("upStatus", "Sent ✓ PIP is transcribing it.", "ok"); loadRecent(); }
    else { let d = ""; try { d = JSON.parse(x.responseText).detail; } catch { d = x.statusText; } say("upStatus", d, "err"); }
  };
  x.onerror = () => { show("upProg", false); say("upStatus", "Couldn't reach PIP.", "err"); };
  x.send(file);
}
$("file").onchange = (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) upload(f); };

async function sharedFile() {  // Android share sheet -> sw.js parked the file in a cache
  if (!new URLSearchParams(location.search).has("shared") || !("caches" in window)) return;
  const cache = await caches.open("pip-share");
  const res = await cache.match("/phone/shared-file");
  if (!res) return;
  const name = res.headers.get("x-name") || "shared.m4a";
  await cache.delete("/phone/shared-file");
  history.replaceState(null, "", location.pathname);
  upload(new File([await res.blob()], name, { type: res.headers.get("content-type") || "" }));
}

// ---- recent meetings ----------------------------------------------------------------------------------------
const STATUS = { RECORDING: "recording", QUEUED: "waiting", TRANSCRIBING: "transcribing", READY: "ready", FAILED: "failed" };
async function loadRecent() {
  try {
    const data = await api("/meetings");
    const items = data.meetings.filter((m) => !m.archived).slice(0, 6);
    $("recent").replaceChildren(...(items.length ? items.map((m) => {
      const p = document.createElement("p");
      const b = document.createElement("b"); b.textContent = m.title;
      const s = document.createElement("span"); s.className = "muted";
      s.textContent = " · " + fmt(m.duration_s || 0) + " · " + (m.summary_status === "READY" ? "summarised" : STATUS[m.status] || m.status);
      p.append(b, s); return p;
    }) : [Object.assign(document.createElement("p"), { className: "muted", textContent: "No meetings yet." })]));
  } catch (e) { $("recent").textContent = e.message; }
}

// ---- start ----------------------------------------------------------------------------------------------------
function render() {
  const paired = !!key;
  show("pairing", !paired); show("app", paired);
  if (paired) {
    $("who").textContent = "Connected as " + (localStorage.getItem(APPNAME) || "this phone") + ". Record here; your PC transcribes and summarises.";
    $("scUrl").textContent = location.origin + "/api/v1/meetings/import?filename=memo.m4a";
    $("scKey").textContent = "Bearer " + key;
    $("pcAddr").textContent = "Your PC: " + location.host;
    loadRecent();
    sharedFile();
  }
}
if ("serviceWorker" in navigator && window.isSecureContext) navigator.serviceWorker.register("sw.js").catch(() => {});
const m = location.hash.match(/pair=([A-Za-z0-9-]+)/);
if (m && !key) { $("code").value = m[1]; render(); pair(m[1]); } else render();
