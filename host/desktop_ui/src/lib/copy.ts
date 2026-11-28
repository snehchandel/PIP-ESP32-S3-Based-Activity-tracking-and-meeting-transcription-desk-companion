/* Copy to the clipboard, and the plain-text forms of a meeting that the Copy menu offers. */
import type { MeetingDetail } from "../api/types";
import { clock, when } from "./meetingFormat";

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea"); // older WebView2: the execCommand path
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}

export function summaryText(m: MeetingDetail): string {
  const s = m.summary;
  const out = [`# ${m.title}`, `${when(m)} · ${clock(m.duration_s)}`, ""];
  if (!s) return out.concat("No summary yet.").join("\n");
  if (s.outcome) out.push(`Outcome: ${s.outcome}`, "");
  out.push(s.summary, "");
  for (const sec of s.sections ?? []) {
    out.push(`## ${sec.title}`);
    if (Array.isArray(sec.content)) out.push(...(sec.content.length ? sec.content.map((x) => `- ${x}`) : ["- (none)"]));
    else out.push(sec.content);
    out.push("");
  }
  if (!s.sections?.length && s.key_points?.length) out.push("## Key points", ...s.key_points.map((k) => `- ${k}`), "");
  if (s.decisions.length) out.push("## Decisions", ...s.decisions.map((d) => `- ${d}`), "");
  const acts = actionsText(m);
  if (acts) out.push("## Action items", acts, "");
  return out.join("\n").trim() + "\n";
}

export function actionsText(m: MeetingDetail): string {
  return (m.summary?.action_items ?? []).map((a) => `- [${a.done || a.status === "task" ? "x" : " "}] ${a.task}`
    + (a.owner ? ` (${a.owner})` : "") + (a.due_date ? ` - due ${a.due_date}` : a.due ? ` - due ${a.due}` : "")).join("\n");
}

export function transcriptText(m: MeetingDetail): string {
  const names = Object.fromEntries(m.speakers.map((s) => [s.key, s.name]));
  const lines: string[] = [];
  let last = "";
  for (const seg of m.segments) { // one line per speaker turn, like the exports
    const who = names[seg.speaker_key] ?? seg.speaker_key;
    if (who === last && lines.length) lines[lines.length - 1] += ` ${seg.text}`;
    else lines.push(`[${clock(seg.start_s)}] ${who}: ${seg.text}`);
    last = who;
  }
  return `${m.title}\n${when(m)}\n\n${lines.join("\n")}\n`;
}
